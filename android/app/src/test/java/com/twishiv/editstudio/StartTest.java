package com.twishiv.editstudio;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;

import android.content.Context;
import com.google.firebase.FirebaseApp;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;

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
}
