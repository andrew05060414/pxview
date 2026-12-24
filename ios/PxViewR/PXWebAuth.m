#import <AuthenticationServices/AuthenticationServices.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTInvalidating.h>
#import <React/RCTUtils.h>

@interface PXWebAuthAttempt : NSObject <ASWebAuthenticationPresentationContextProviding>
@property (nonatomic, copy) NSString *identifier;
@property (nonatomic, strong) ASWebAuthenticationSession *session;
@property (nonatomic, strong) UIWindow *anchor;
@property (nonatomic, copy) RCTPromiseResolveBlock resolve;
@property (nonatomic, copy) RCTPromiseRejectBlock reject;
@end

@implementation PXWebAuthAttempt

- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session
{
  return self.anchor;
}

@end

@interface PXWebAuth : NSObject <RCTBridgeModule, RCTInvalidating>
@property (nonatomic, strong) PXWebAuthAttempt *active;
@property (nonatomic, assign) BOOL invalidated;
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

// All active-record reads and changes occur on the main queue. Detach before
// settling or canceling, because callbacks from an old session may arrive late.
- (BOOL)detachAttempt:(PXWebAuthAttempt *)attempt
{
  if (attempt == nil || self.active != attempt) {
    return NO;
  }
  self.active = nil;
  return YES;
}

- (void)cancelAttempt:(PXWebAuthAttempt *)attempt
{
  if (![self detachAttempt:attempt]) {
    return;
  }
  [attempt.session cancel];
  attempt.resolve((id)kCFNull);
}

- (void)completeAttempt:(PXWebAuthAttempt *)attempt
            callbackURL:(NSURL *)callbackURL
                  error:(NSError *)error
{
  if (![self detachAttempt:attempt]) {
    return;
  }
  if (callbackURL != nil && error == nil) {
    NSURLComponents *callback = [NSURLComponents componentsWithURL:callbackURL resolvingAgainstBaseURL:NO];
    if (![callback.scheme isEqualToString:@"pixiv"] ||
        ![callback.percentEncodedHost isEqualToString:@"account"] ||
        ![callback.percentEncodedPath isEqualToString:@"/login"] ||
        callback.user != nil || callback.password != nil || callback.port != nil ||
        callback.fragment != nil) {
      attempt.reject(@"E_WEB_AUTH_CALLBACK", @"Invalid login callback", nil);
      return;
    }
    attempt.resolve(callbackURL.absoluteString);
  } else if ([error.domain isEqualToString:ASWebAuthenticationSessionErrorDomain] &&
             error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin) {
    attempt.resolve((id)kCFNull);
  } else {
    // Do not pass NSError or its text to JS; it can contain navigation details.
    attempt.reject(@"E_WEB_AUTH", @"Login failed", nil);
  }
}

// Login in the system browser and return the callback only to this attempt.
RCT_EXPORT_METHOD(start:(NSString *)url
                  callbackScheme:(NSString *)scheme
                  attemptId:(NSString *)attemptId
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  if (self.invalidated) {
    reject(@"E_WEB_AUTH_INVALIDATED", @"Login is unavailable", nil);
    return;
  }

  NSURLComponents *components = [NSURLComponents componentsWithString:url ?: @""];
  NSURL *pageURL = components.URL;
  if (pageURL == nil ||
      ![components.scheme isEqualToString:@"https"] ||
      ![components.percentEncodedHost isEqualToString:@"app-api.pixiv.net"] ||
      ![components.percentEncodedPath isEqualToString:@"/web/v1/login"] ||
      components.user != nil || components.password != nil ||
      components.port != nil || components.fragment != nil ||
      ![scheme isEqualToString:@"pixiv"] || attemptId.length == 0) {
    reject(@"E_WEB_AUTH_URL", @"Invalid login URL or callback", nil);
    return;
  }

  UIWindow *anchor = RCTKeyWindow();
  if (anchor == nil) {
    reject(@"E_WEB_AUTH_START", @"Cannot open the login window", nil);
    return;
  }

  // Require a unique identifier for each attempt. A rejected duplicate must
  // not cancel a currently presented session.
  if ([self.active.identifier isEqualToString:attemptId]) {
    reject(@"E_WEB_AUTH_START", @"Login is already in progress", nil);
    return;
  }

  [self cancelAttempt:self.active];

  PXWebAuthAttempt *attempt = [PXWebAuthAttempt new];
  attempt.identifier = attemptId;
  attempt.anchor = anchor;
  attempt.resolve = resolve;
  attempt.reject = reject;

  __weak PXWebAuth *weakSelf = self;
  __weak PXWebAuthAttempt *weakAttempt = attempt;
  void (^completion)(NSURL *, NSError *) = ^(NSURL *callbackURL, NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      [weakSelf completeAttempt:weakAttempt callbackURL:callbackURL error:error];
    });
  };

  ASWebAuthenticationSession *session;
  if (@available(iOS 17.4, *)) {
    session = [[ASWebAuthenticationSession alloc]
        initWithURL:pageURL
           callback:[ASWebAuthenticationSessionCallback callbackWithCustomScheme:@"pixiv"]
  completionHandler:completion];
  } else {
    session = [[ASWebAuthenticationSession alloc] initWithURL:pageURL
                                            callbackURLScheme:@"pixiv"
                                            completionHandler:completion];
  }

  attempt.session = session;
  session.presentationContextProvider = attempt;
  self.active = attempt;
  if (![session start] && [self detachAttempt:attempt]) {
    reject(@"E_WEB_AUTH_START", @"Cannot open the login window", nil);
  }
}

// Idempotent; an old screen's cleanup cannot cancel a newer attempt.
RCT_EXPORT_METHOD(cancel:(NSString *)attemptId
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  if ([self.active.identifier isEqualToString:attemptId]) {
    [self cancelAttempt:self.active];
  }
  resolve((id)kCFNull);
}

- (void)invalidate
{
  void (^cleanup)(void) = ^{
    self.invalidated = YES;
    [self cancelAttempt:self.active];
  };
  if ([NSThread isMainThread]) {
    cleanup();
  } else {
    dispatch_async(dispatch_get_main_queue(), cleanup);
  }
}

@end
