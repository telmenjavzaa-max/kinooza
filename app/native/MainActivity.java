package mn.kinooza.app;

import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

// DRM (Widevine) хамгаалалттай видеог WebView дотор тоглуулахын тулд "protected media" зөвшөөрлийг олгоно.
public class MainActivity extends BridgeActivity {
  // Screenshot болон дэлгэц бичлэгийг хаана (бичлэг дээр хар дэлгэц гарна)
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
  }

  @Override
  public void onStart() {
    super.onStart();
    if (bridge == null || bridge.getWebView() == null) return;
    bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
      @Override
      public void onPermissionRequest(final PermissionRequest request) {
        for (String r : request.getResources()) {
          if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(r)) {
            request.grant(new String[] { r });
            return;
          }
        }
        super.onPermissionRequest(request);
      }
    });
  }
}
