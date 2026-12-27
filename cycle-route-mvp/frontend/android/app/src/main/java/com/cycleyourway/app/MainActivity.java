package com.cycleyourway.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(StartScreenPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
