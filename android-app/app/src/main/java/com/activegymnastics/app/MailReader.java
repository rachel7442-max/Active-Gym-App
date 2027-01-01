package com.activegymnastics.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.regex.Pattern;

import javax.mail.Address;
import javax.mail.FetchProfile;
import javax.mail.Folder;
import javax.mail.Message;
import javax.mail.Part;
import javax.mail.Session;
import javax.mail.Store;
import javax.mail.internet.ContentType;
import javax.mail.internet.InternetAddress;
import javax.mail.internet.MimeMultipart;
import javax.mail.internet.MimeUtility;
import javax.mail.search.ComparisonTerm;
import javax.mail.search.ReceivedDateTerm;

/**
 * Reads teachers' hours emails from the Yahoo inbox. Opens it read-only: nothing is changed, deleted or marked as read.
 * Only emails whose subject starts with the chosen words are opened; of all others only the subject and sender are seen.
 */
class MailReader {
    static final Pattern REPLY = Pattern.compile("^(\\s*(re|fwd?)\\s*:)+\\s*", Pattern.CASE_INSENSITIVE);

    static JSONArray read(String host, int port, boolean ssl, String user, String password, String start, int days) throws Exception {
        String proto = ssl ? "imaps" : "imap";
        Properties p = new Properties();
        for (String k : new String[]{"connectiontimeout", "timeout", "writetimeout"}) p.put("mail." + proto + "." + k, "25000");
        p.put("mail." + proto + ".peek", "true");
        p.put("mail.imaps.ssl.checkserveridentity", "true");
        Store store = Session.getInstance(p).getStore(proto);
        store.connect(host, port, user, password);
        try {
            Folder in = store.getFolder("INBOX");
            in.open(Folder.READ_ONLY);
            Date since = new Date(System.currentTimeMillis() - days * 86400000L);
            Message[] all = in.search(new ReceivedDateTerm(ComparisonTerm.GE, since));
            FetchProfile fp = new FetchProfile();
            fp.add(FetchProfile.Item.ENVELOPE);
            in.fetch(all, fp);
            JSONArray out = new JSONArray();
            for (Message m : all) {
                String subject = m.getSubject() == null ? "" : m.getSubject().trim(), plain = REPLY.matcher(subject).replaceFirst("");
                if (!plain.toLowerCase(Locale.ROOT).startsWith(start.toLowerCase(Locale.ROOT))) continue;
                Address[] from = m.getFrom();
                InternetAddress a = from != null && from.length > 0 && from[0] instanceof InternetAddress ? (InternetAddress) from[0] : null;
                String sender = a == null || a.getAddress() == null ? "" : a.getAddress().toLowerCase(Locale.ROOT);
                if (sender.equalsIgnoreCase(user) && !plain.equals(subject)) continue;   // your own replies
                long at = (m.getReceivedDate() != null ? m.getReceivedDate() : new Date()).getTime();
                String[] mid = m.getHeader("Message-ID");
                out.put(new JSONObject().put("id", "y" + hash(mid != null && mid.length > 0 ? mid[0].trim() : sender + at + subject))
                        .put("from", sender).put("name", a == null || a.getPersonal() == null ? "" : a.getPersonal())
                        .put("subject", cut(subject, 200)).put("text", cut(text(m), 2000)).put("at", at));
            }
            in.close(false);
            return out;
        } finally {
            try { store.close(); } catch (Exception e) { /* already closed */ }
        }
    }

    static String cut(String s, int n) { s = s.replace("\u0000", "").trim(); return s.length() > n ? s.substring(0, n) : s; }

    static String hash(String s) throws Exception {
        StringBuilder b = new StringBuilder();
        for (byte x : MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))) b.append(String.format(Locale.ROOT, "%02x", x));
        return b.substring(0, 40);
    }

    /** The plain text of an email; from the HTML part when there is no plain one. */
    static String text(Part m) throws Exception {
        List<Part> parts = new ArrayList<>();
        collect(m, parts);
        for (Part p : parts) if (p.isMimeType("text/plain")) { String t = content(p); if (!t.trim().isEmpty()) return t; }
        for (Part p : parts) if (p.isMimeType("text/html")) return fromHtml(content(p));
        return "";
    }

    static void collect(Part p, List<Part> out) throws Exception {
        if (Part.ATTACHMENT.equalsIgnoreCase(p.getDisposition())) return;
        if (p.isMimeType("multipart/*")) {
            MimeMultipart mp = new MimeMultipart(p.getDataHandler().getDataSource());
            for (int i = 0; i < mp.getCount(); i++) collect(mp.getBodyPart(i), out);
        } else if (p.isMimeType("text/*")) out.add(p);
    }

    static String content(Part p) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try (InputStream in = p.getInputStream()) {
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0 && b.size() < 300000; ) b.write(buf, 0, n);
        }
        Charset cs = StandardCharsets.UTF_8;
        try {
            String c = new ContentType(p.getContentType()).getParameter("charset");
            if (c != null) cs = Charset.forName(MimeUtility.javaCharset(c));
        } catch (Exception e) { /* unknown: use UTF-8 */ }
        return new String(b.toByteArray(), cs);
    }

    static String fromHtml(String h) {
        h = h.replaceAll("(?is)<(style|script|head)\\b.*?</\\1>", "").replaceAll("(?is)<blockquote.*", "").replaceAll("\\s+", " ")
             .replaceAll("(?i)<br\\s*/?>|</(p|div|li|tr)>", "\n").replaceAll("<[^>]+>", "");
        return h.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&");
    }
}
