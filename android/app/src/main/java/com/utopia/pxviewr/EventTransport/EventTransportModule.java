package com.utopia.pxviewr.EventTransport;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.ConnectionSpec;
import okhttp3.CookieJar;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Sends events to PXRead. React Native's own fetch cannot refuse a redirect, and would pass a
 * private bookmark on to wherever the server points.
 */
public class EventTransportModule extends ReactContextBaseJavaModule {

  public static final String NAME = "PXEventTransport";
  private static final String ERROR = "E_EVENT_TRANSPORT";

  // Not derived from React Native's client, which shares cookies with the rest of the app.
  static final OkHttpClient CLIENT =
      new OkHttpClient.Builder()
          .followRedirects(false)
          .followSslRedirects(false)
          .cookieJar(CookieJar.NO_COOKIES)
          // Without ConnectionSpec.CLEARTEXT an http:// address fails before it connects.
          .connectionSpecs(Collections.singletonList(ConnectionSpec.MODERN_TLS))
          .callTimeout(10, TimeUnit.SECONDS)
          .build();

  private volatile Call call;

  public EventTransportModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return NAME;
  }

  static Request request(String url, String token, String body) {
    Request.Builder request =
        new Request.Builder()
            .url(url)
            .post(
                RequestBody.create(
                    MediaType.parse("application/json"), body.getBytes(StandardCharsets.UTF_8)));
    if (!token.isEmpty()) {
      request.header("Authorization", "Bearer " + token);
    }
    return request.build();
  }

  /** Resolves with the HTTP status, a redirect included. Rejects when there was no answer. */
  @ReactMethod
  public void post(String url, String token, String body, final Promise promise) {
    try {
      call = CLIENT.newCall(request(url, token, body));
    } catch (IllegalArgumentException e) {
      promise.reject(ERROR, "Invalid PXRead address or token");
      return;
    }
    call.enqueue(
        new Callback() {
          @Override
          public void onFailure(Call failed, IOException e) {
            promise.reject(ERROR, "No answer from PXRead");
          }

          @Override
          public void onResponse(Call answered, Response response) {
            response.close();
            promise.resolve(response.code());
          }
        });
  }

  @ReactMethod
  public void cancel() {
    if (call != null) {
      call.cancel();
    }
  }

  @Override
  public void invalidate() {
    cancel();
    super.invalidate();
  }
}
