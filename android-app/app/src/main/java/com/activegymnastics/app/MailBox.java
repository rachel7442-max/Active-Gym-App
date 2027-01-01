package com.activegymnastics.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The Yahoo sign-in, kept on this phone only. The app password is encrypted with a key that never leaves the phone's
 * secure storage, and the web page can set it but never read it back.
 */
class MailBox {
    static final String KEY = "yahoo-mail";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("mailbox", Context.MODE_PRIVATE); }

    static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(KEY)) {
            KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            g.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            g.generateKey();
        }
        return (SecretKey) ks.getKey(KEY, null);
    }

    static void save(Context c, String user, String password) throws Exception {
        Cipher x = Cipher.getInstance("AES/GCM/NoPadding");
        x.init(Cipher.ENCRYPT_MODE, key());
        prefs(c).edit().putString("user", user.trim()).putString("iv", Base64.encodeToString(x.getIV(), Base64.NO_WRAP))
                .putString("pw", Base64.encodeToString(x.doFinal(password.replaceAll("\\s", "").getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP)).apply();
    }

    static String password(Context c) throws Exception {
        Cipher x = Cipher.getInstance("AES/GCM/NoPadding");
        x.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(prefs(c).getString("iv", ""), Base64.NO_WRAP)));
        return new String(x.doFinal(Base64.decode(prefs(c).getString("pw", ""), Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    static String user(Context c) { return prefs(c).getString("user", ""); }

    static void forget(Context c) { prefs(c).edit().clear().apply(); }

    /** {"mails":[…]} or {"error":"password" | "secure" | "internet" | "other"} */
    static JSONObject check(Context c, String subject, int days, String testHost) throws Exception {
        JSONObject out = new JSONObject();
        try {
            boolean test = testHost != null;
            String[] h = test ? testHost.split(":") : new String[]{"imap.mail.yahoo.com", "993"};
            JSONArray mails = MailReader.read(h[0], Integer.parseInt(h[1]), !test, user(c), password(c), subject, Math.max(1, Math.min(60, days)));
            return out.put("mails", mails);
        } catch (Throwable e) {
            String kind = "other";
            for (Throwable t = e; t != null; t = t.getCause()) {
                if (t instanceof javax.mail.AuthenticationFailedException || t instanceof java.security.GeneralSecurityException && !(t instanceof java.security.cert.CertificateException)) { kind = "password"; break; }
                if (t instanceof javax.net.ssl.SSLException || t instanceof java.security.cert.CertificateException) { kind = "secure"; break; }
                if (t instanceof java.io.IOException) kind = "internet";
            }
            return out.put("error", kind);
        }
    }
}
