#import <Foundation/Foundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTInvalidating.h>

static NSString *const PXEventTransportError = @"E_EVENT_TRANSPORT";

// Sends events to PXRead. React Native's own fetch cannot refuse a redirect, and would pass a
// private bookmark on to wherever the server points, along with shared cookies.
// pxviewEvents.js checks the address: http:// only for a server in the local network.
@interface PXEventTransport : NSObject <RCTBridgeModule, RCTInvalidating, NSURLSessionTaskDelegate>
@end

@implementation PXEventTransport {
  NSURLSession *_session;
  NSURLSessionDataTask *_task;
}

RCT_EXPORT_MODULE();

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  if (self = [super init]) {
    NSURLSessionConfiguration *configuration =
      [NSURLSessionConfiguration ephemeralSessionConfiguration];
    configuration.HTTPCookieStorage = nil;
    configuration.HTTPShouldSetCookies = NO;
    configuration.URLCredentialStorage = nil;
    configuration.URLCache = nil;
    configuration.timeoutIntervalForResource = 10;
    _session = [NSURLSession sessionWithConfiguration:configuration
                                             delegate:self
                                        delegateQueue:nil];
  }
  return self;
}

// The session keeps its delegate alive until it is invalidated.
- (void)invalidate
{
  [_session invalidateAndCancel];
}

// Resolves with the HTTP status, a redirect included. Rejects when there was no answer.
RCT_EXPORT_METHOD(post:(NSString *)address
                  token:(NSString *)token
                  body:(NSString *)body
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  NSURL *url = [NSURL URLWithString:address];
  NSString *scheme = url.scheme.lowercaseString;
  if (![scheme isEqualToString:@"https"] && ![scheme isEqualToString:@"http"]) {
    reject(PXEventTransportError, @"Invalid PXRead address", nil);
    return;
  }

  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
  request.HTTPMethod = @"POST";
  request.HTTPShouldHandleCookies = NO;
  request.HTTPBody = [body dataUsingEncoding:NSUTF8StringEncoding];
  [request setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
  if (token.length > 0) {
    [request setValue:[@"Bearer " stringByAppendingString:token]
      forHTTPHeaderField:@"Authorization"];
  }

  _task = [_session dataTaskWithRequest:request
                      completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
    if (error) {
      reject(PXEventTransportError, @"No answer from PXRead", nil);
    } else {
      resolve(@(((NSHTTPURLResponse *)response).statusCode));
    }
  }];
  [_task resume];
}

RCT_EXPORT_METHOD(cancel)
{
  [_task cancel];
}

- (void)URLSession:(NSURLSession *)session
                          task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response
                    newRequest:(NSURLRequest *)request
             completionHandler:(void (^)(NSURLRequest *))completionHandler
{
  completionHandler(nil);
}

@end
