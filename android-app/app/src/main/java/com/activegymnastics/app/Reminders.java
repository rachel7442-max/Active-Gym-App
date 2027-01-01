package com.activegymnastics.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/**
 * Morning and afternoon notifications, without a browser.
 * The app's page hands over the times and the texts for the coming days (see pushNotif in index.html);
 * here they are only saved and shown on time. Also woken after a restart, an update or a clock change.
 */
public class Reminders extends BroadcastReceiver {
    static final String FIRE = "com.activegymnastics.app.REMIND", CHANNEL = "daily";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reminders", Context.MODE_PRIVATE); }

    static JSONObject config(Context c) {
        try { return new JSONObject(prefs(c).getString("config", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    static void save(Context c, String json) {
        prefs(c).edit().putString("config", json).apply();
        schedule(c);
    }

    static PendingIntent alarm(Context c, String slot) {
        Intent i = new Intent(c, Reminders.class).setAction(FIRE).putExtra("slot", slot);
        return PendingIntent.getBroadcast(c, slot.equals("m") ? 1 : 2, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Sets the next morning and the next afternoon alarm (or removes them when turned off). */
    static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        JSONObject cfg = config(c);
        for (String slot : new String[]{"m", "a"}) {
            PendingIntent pi = alarm(c, slot);
            am.cancel(pi);
            if (!cfg.optBoolean("on")) continue;
            try {
                String[] hm = cfg.getString(slot).split(":");
                Calendar t = Calendar.getInstance();
                t.set(Calendar.HOUR_OF_DAY, Integer.parseInt(hm[0]));
                t.set(Calendar.MINUTE, Integer.parseInt(hm[1]));
                t.set(Calendar.SECOND, 0);
                t.set(Calendar.MILLISECOND, 0);
                if (t.getTimeInMillis() <= System.currentTimeMillis()) t.add(Calendar.DAY_OF_MONTH, 1);
                if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms())
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t.getTimeInMillis(), pi);
                else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t.getTimeInMillis(), pi);
            } catch (Exception e) { /* no valid time saved: nothing to set */ }
        }
    }

    static void channel(Context c) {
        c.getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "Morning and afternoon reminders", NotificationManager.IMPORTANCE_HIGH));
    }

    static boolean allowed(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
        return nm.areNotificationsEnabled() && (ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    static void show(Context c, String slot) {
        boolean morning = slot.equals("m");
        String title = morning ? "☀️ Good morning!" : "👋 Good afternoon!", body = "Open the app to see today's classes and to-dos.";
        String day = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        JSONObject plan = config(c).optJSONObject("plan"), today = plan == null ? null : plan.optJSONObject(day);
        JSONObject n = today == null ? null : today.optJSONObject(slot);
        if (n != null) { title = n.optString("title", title); body = n.optString("body", body); }
        channel(c);
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        c.getSystemService(NotificationManager.class).notify(1, new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify).setColor(Color.rgb(0x4A, 0x1D, 0x7A))
                .setContentTitle(title).setContentText(body.split("\n")[0])
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(open).setAutoCancel(true).build());
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (FIRE.equals(i.getAction()) && config(c).optBoolean("on")) {
            String slot = i.getStringExtra("slot");
            show(c, slot == null ? "m" : slot);
        }
        schedule(c);
    }
}
