package com.twishiv.editstudio;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(StudioPlugin.class);
        // A recreated activity still carries its first intent; do not import the same shared file twice.
        if (state != null) getIntent().removeExtra(Intent.EXTRA_STREAM);
        super.onCreate(state);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
}
