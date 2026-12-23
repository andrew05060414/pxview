#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>

@interface PXFilePicker : NSObject <RCTBridgeModule, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate>
@property (nonatomic, copy) RCTPromiseResolveBlock pendingResolve;
@property (nonatomic, copy) RCTPromiseRejectBlock pendingReject;
@property (nonatomic, assign) BOOL isExporting;
@property (nonatomic, strong) NSURL *pendingTempDir;
@property (nonatomic, copy) NSString *pendingFileName;
@end

@implementation PXFilePicker

static const NSUInteger PXMaxBackupBytes = 20 * 1024 * 1024;
static NSString * const PXBackupFileName = @"backup.json";

// The picker is still closing when its delegate is called, and iOS drops
// anything presented meanwhile, like the share sheet that follows an export.
static void PXAfterDismissal(UIViewController *picker, NSInteger attempts, dispatch_block_t block)
{
  if (picker.presentingViewController == nil || attempts == 0) {
    block();
    return;
  }
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    PXAfterDismissal(picker, attempts - 1, block);
  });
}

RCT_EXPORT_MODULE();

+ (BOOL)requiresMainQueueSetup
{
  return YES;
}

- (void)cleanupPendingTempDir
{
  if (self.pendingTempDir != nil) {
    [[NSFileManager defaultManager] removeItemAtURL:self.pendingTempDir error:nil];
    self.pendingTempDir = nil;
  }
}

RCT_EXPORT_METHOD(pickJsonFile:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.pendingResolve != nil) {
      reject(@"E_PICKER_BUSY", @"File picker is already open", nil);
      return;
    }

    UIViewController *presenter = RCTPresentedViewController();
    if (!presenter) {
      reject(@"E_NO_VIEW_CONTROLLER", @"Unable to find presenter view controller", nil);
      return;
    }

    self.pendingResolve = resolve;
    self.pendingReject = reject;
    self.isExporting = NO;
    self.pendingFileName = nil;

    UIDocumentPickerViewController *picker =
      [[UIDocumentPickerViewController alloc]
        initForOpeningContentTypes:@[UTTypeJSON, UTTypePlainText]
                            asCopy:YES];
    picker.delegate = self;
    picker.presentationController.delegate = self;
    picker.allowsMultipleSelection = NO;
    [presenter presentViewController:picker animated:YES completion:nil];
  });
}

RCT_EXPORT_METHOD(saveTextFile:(NSString *)fileName
                  content:(NSString *)content
                  mimeType:(NSString *)mimeType
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.pendingResolve != nil) {
      reject(@"E_PICKER_BUSY", @"File picker is already open", nil);
      return;
    }
    if (content == nil) {
      reject(@"E_INVALID_CONTENT", @"Content to save is required", nil);
      return;
    }

    UIViewController *presenter = RCTPresentedViewController();
    if (!presenter) {
      reject(@"E_NO_VIEW_CONTROLLER", @"Unable to find presenter view controller", nil);
      return;
    }

    NSString *trimmedName = [fileName stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    NSString *safeFileName = (trimmedName.length > 0) ? [trimmedName lastPathComponent] : @"export.txt";
    if ([safeFileName caseInsensitiveCompare:PXBackupFileName] == NSOrderedSame
        && [content lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > PXMaxBackupBytes) {
      reject(@"E_FILE_TOO_LARGE", @"Backup file exceeds size limit", nil);
      return;
    }
    NSURL *tempDir = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:[[NSUUID UUID] UUIDString]] isDirectory:YES];
    NSError *dirError = nil;
    if (![[NSFileManager defaultManager] createDirectoryAtURL:tempDir withIntermediateDirectories:YES attributes:nil error:&dirError]) {
      reject(@"E_WRITE_FAILED", dirError.localizedDescription ?: @"Unable to create temp directory", dirError);
      return;
    }

    NSURL *tempFileURL = [tempDir URLByAppendingPathComponent:safeFileName];
    NSError *writeError = nil;
    if (![content writeToURL:tempFileURL atomically:YES encoding:NSUTF8StringEncoding error:&writeError]) {
      [[NSFileManager defaultManager] removeItemAtURL:tempDir error:nil];
      reject(@"E_WRITE_FAILED", writeError.localizedDescription ?: @"Unable to prepare export file", writeError);
      return;
    }

    self.pendingResolve = resolve;
    self.pendingReject = reject;
    self.isExporting = YES;
    self.pendingTempDir = tempDir;
    self.pendingFileName = safeFileName;

    UIDocumentPickerViewController *picker =
      [[UIDocumentPickerViewController alloc] initForExportingURLs:@[tempFileURL] asCopy:YES];
    picker.delegate = self;
    picker.presentationController.delegate = self;
    [presenter presentViewController:picker animated:YES completion:nil];
  });
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller
didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls
{
  RCTPromiseResolveBlock resolve = self.pendingResolve;
  RCTPromiseRejectBlock reject = self.pendingReject;
  BOOL isExporting = self.isExporting;
  NSString *fileName = self.pendingFileName;
  self.pendingResolve = nil;
  self.pendingReject = nil;
  self.isExporting = NO;
  self.pendingFileName = nil;
  [self cleanupPendingTempDir];

  if (!resolve || urls.count == 0) {
    if (resolve) {
      resolve([NSNull null]);
    }
    return;
  }

  NSURL *url = urls.firstObject;
  if (isExporting) {
    PXAfterDismissal(controller, 20, ^{
      resolve(@{
        @"uri": url.absoluteString ?: @"",
        @"fileName": fileName ?: @"",
      });
    });
    return;
  }

  BOOL didStartAccessing = [url startAccessingSecurityScopedResource];
  NSError *error = nil;
  NSString *content = [NSString stringWithContentsOfURL:url
                                               encoding:NSUTF8StringEncoding
                                                  error:&error];
  if (didStartAccessing) {
    [url stopAccessingSecurityScopedResource];
  }

  if (error || !content) {
    if (reject) {
      reject(@"E_READ_FAILED", error.localizedDescription ?: @"Unable to read selected file", error);
    }
    return;
  }

  resolve(@{
    @"uri": url.absoluteString ?: @"",
    @"content": content,
  });
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller
{
  [self cancelPending];
}

// Closing the sheet with a swipe does not always count as cancelled. Without
// this the picker would stay "open" and refuse every later export or import.
- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController
{
  [self cancelPending];
}

- (void)cancelPending
{
  RCTPromiseResolveBlock resolve = self.pendingResolve;
  self.pendingResolve = nil;
  self.pendingReject = nil;
  self.isExporting = NO;
  self.pendingFileName = nil;
  [self cleanupPendingTempDir];
  if (resolve) {
    resolve([NSNull null]);
  }
}

@end
