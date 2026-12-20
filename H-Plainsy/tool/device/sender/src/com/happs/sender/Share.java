package com.happs.sender;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/**
 * Started from adb with the extras name, mime and action (SEND or VIEW).
 * Hands one photo from this app's files to Plainsy, then closes.
 */
public class Share extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String name = getIntent().getStringExtra("name");
        if (name == null) {
            // Opened with nothing to share: just make the files folder.
            getExternalFilesDir(null);
            finish();
            return;
        }
        String mime = getIntent().getStringExtra("mime");
        String action = getIntent().getStringExtra("action");
        Uri uri = Uri.parse("content://com.happs.sender.files/" + Uri.encode(name));
        Intent out;
        if ("VIEW".equals(action)) {
            out = new Intent(Intent.ACTION_VIEW);
            out.setDataAndType(uri, mime);
        } else {
            out = new Intent(Intent.ACTION_SEND);
            out.setType(mime);
            out.putExtra(Intent.EXTRA_STREAM, uri);
        }
        out.setComponent(new ComponentName("com.plainsy.app", "com.plainsy.app.MainActivity"));
        out.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivity(out);
        finish();
    }
}
