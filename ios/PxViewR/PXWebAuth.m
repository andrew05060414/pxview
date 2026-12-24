#import <AuthenticationServices/AuthenticationServices.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>

// Login in the system window. It shares the cookies, saved passwords and
// passkeys of Safari, which the web view inside the app cannot see, and it
// keeps the callback from other apps that claim the same URL scheme.
@interface PXWebAuth : NSObject <RCTBridgeModule, ASWebAuthenticationPresentationContextProviding>
@property (nonatomic, strong) ASWebAuthenticationSession *session;
@property (nonatomic, strong) UIWindow *anchor;
@end

@implementation PXWebAuth

RCT_EXPORT_MODULE();

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (dispatch_queue_t)methodQueue
{
  return dispatch_get_main_queue();
}

// Resolves with the callback URL, or with null when the user closes the window.
RCT_EXPORT_METHOD(start:(NSString *)url
                  callbackScheme:(NSString *)scheme
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  NSURL *pageURL = [NSURL URLWithString:url];
  if (pageURL == nil) {
    reject(@"E_WEB_AUTH_URL", @"Invalid login URL", nil);
    return;
  }

  // A session left over from an earlier try would keep the new one from opening.
  [self.session cancel];

  __weak PXWebAuth *weakSelf = self;
  __block ASWebAuthenticationSession *session = nil;
  void (^completion)(NSURL *, NSError *) = ^(NSURL *callbackURL, NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (weakSelf.session == session) {
        weakSelf.session = nil;
      }
      session = nil;
      if (callbackURL != nil) {
        resolve(callbackURL.absoluteString);
      } else if ([error.domain isEqualToString:ASWebAuthenticationSessionErrorDomain] &&
                 error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin) {
        resolve((id)kCFNull);
      } else {
        reject(@"E_WEB_AUTH", error.localizedDescription ?: @"Login failed", error);
      }
    });
  };

  if (@available(iOS 17.4, *)) {
    session = [[ASWebAuthenticationSession alloc]
        initWithURL:pageURL
           callback:[ASWebAuthenticationSessionCallback callbackWithCustomScheme:scheme]
  completionHandler:completion];
  } else {
    session = [[ASWebAuthenticationSession alloc] initWithURL:pageURL
                                            callbackURLScheme:scheme
                                            completionHandler:completion];
  }

  self.anchor = RCTKeyWindow();
  session.presentationContextProvider = self;
  self.session = session;
  if (![session start]) {
    self.session = nil;
    session = nil;
    reject(@"E_WEB_AUTH_START", @"Cannot open the login window", nil);
  }
}

- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session
{
  return self.anchor;
}

@end
