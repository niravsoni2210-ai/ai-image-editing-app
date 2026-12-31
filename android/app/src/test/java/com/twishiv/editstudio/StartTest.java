package com.twishiv.editstudio;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerWebSettings;
import com.google.firebase.FirebaseApp;
import java.lang.reflect.Field;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.shadows.ShadowWebView;

/** The app must start with and without the file that connects it to a server. */
@RunWith(RobolectricTestRunner.class)
public class StartTest {
    @Test
    public void firebaseIsThereOnce() {
        Context c = RuntimeEnvironment.getApplication();
        MainActivity.prepareFirebase(c);
        MainActivity.prepareFirebase(c);
        assertEquals(1, FirebaseApp.getApps(c).size());
        assertNotNull(FirebaseApp.getInstance());
    }

    /** The test phone has no service workers; the app only switches them off. */
    @Implements(ServiceWorkerController.class)
    public static class NoWorkers {
        @Implementation
        protected static ServiceWorkerController getInstance() {
            return new ServiceWorkerController() {
                @Override
                public ServiceWorkerWebSettings getServiceWorkerWebSettings() { return null; }

                @Override
                public void setServiceWorkerClient(ServiceWorkerClient client) {}
            };
        }
    }

    /** Google and phone sign-in are refused on the first tap unless the app's settings name them. This starts the app and asks the plugin itself. */
    @Test
    @Config(shadows = NoWorkers.class)
    public void googleAndPhoneAreSwitchedOn() throws Exception {
        PackageInfo web = new PackageInfo();
        web.packageName = "com.google.android.webview";
        web.versionName = "140.0.0.0";
        ShadowWebView.setCurrentWebViewPackage(web);
        MainActivity app = Robolectric.buildActivity(MainActivity.class).create().get();
        Object inside = read(app.getBridge().getPlugin("FirebaseAuthentication").getInstance(), "implementation");
        assertNotNull("Google", read(inside, "googleAuthProviderHandler"));
        assertNotNull("phone", read(inside, "phoneAuthProviderHandler"));
    }

    private static Object read(Object from, String name) throws Exception {
        Field f = from.getClass().getDeclaredField(name);
        f.setAccessible(true);
        return f.get(from);
    }
}
