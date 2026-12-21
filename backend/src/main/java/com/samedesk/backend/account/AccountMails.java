package com.samedesk.backend.account;

import com.samedesk.backend.mail.MailMessage;
import com.samedesk.backend.mail.Mailer;
import org.springframework.stereotype.Component;

/**
 * The text of the account mails (Turkish, plain text). Links point to frontend pages (APP_URL + path) with the
 * one-time token after {@code #token=}; the frontend reads it there and posts it to the API.
 */
@Component
public class AccountMails {

    /** Frontend page that asks for the new password and posts it with the token to /auth/password/reset. */
    public static final String RESET_PAGE = "/sifre-sifirla";

    /** Frontend page that posts the token to /auth/email/verify (verification and e-mail change). */
    public static final String VERIFY_PAGE = "/eposta-dogrula";

    /** Frontend page where a signed-out user asks for a reset link. */
    public static final String FORGOT_PAGE = "/sifremi-unuttum";

    private static final String SIGNATURE = "\n\nSameDesk";

    private final Mailer mailer;

    public AccountMails(Mailer mailer) {
        this.mailer = mailer;
    }

    MailMessage passwordReset(String to, String username, String token, long ttlMinutes) {
        return new MailMessage(to, "SameDesk şifre sıfırlama",
                "Merhaba " + username + ",\n\n"
                        + "Şifreni sıfırlamak için bu bağlantıyı aç (" + ttlMinutes + " dakika geçerli, bir kez kullanılır):\n"
                        + mailer.link(RESET_PAGE, token) + "\n\n"
                        + "Bu isteği sen yapmadıysan bu e-postayı yok say; şifren değişmez." + SIGNATURE);
    }

    MailMessage passwordChanged(String to, String username) {
        return new MailMessage(to, "SameDesk şifren değişti",
                "Merhaba " + username + ",\n\n"
                        + "Hesabının şifresi az önce değişti ve bütün cihazlarda oturum kapandı.\n"
                        + "Bunu sen yapmadıysan hemen şifre sıfırlama iste: " + mailer.page(FORGOT_PAGE)
                        + SIGNATURE);
    }

    MailMessage verifyEmail(String to, String username, String token, long ttlHours) {
        return new MailMessage(to, "SameDesk e-posta adresini doğrula",
                "Merhaba " + username + ",\n\n"
                        + "E-posta adresini doğrulamak için bu bağlantıyı aç (" + ttlHours + " saat geçerli, bir kez kullanılır):\n"
                        + mailer.link(VERIFY_PAGE, token) + "\n\n"
                        + "SameDesk'e sen kaydolmadıysan bu e-postayı yok say." + SIGNATURE);
    }

    MailMessage registerAttemptOnExistingAccount(String to, String username) {
        return new MailMessage(to, "SameDesk: bu adresle zaten hesabın var",
                "Merhaba " + username + ",\n\n"
                        + "Biri bu e-posta adresiyle SameDesk'e kaydolmayı denedi, ama bu adresle zaten hesabın var.\n"
                        + "Sen denediysen giriş yap; şifreni hatırlamıyorsan sıfırla: " + mailer.page(FORGOT_PAGE) + "\n\n"
                        + "Sen denemediysen bu e-postayı yok say; hesabında hiçbir şey değişmedi." + SIGNATURE);
    }

    MailMessage confirmNewEmail(String to, String username, String token, long ttlHours) {
        return new MailMessage(to, "SameDesk yeni e-posta adresini onayla",
                "Merhaba " + username + ",\n\n"
                        + "SameDesk hesabının e-posta adresini bu adresle değiştirmek için bağlantıyı aç (" + ttlHours
                        + " saat geçerli, bir kez kullanılır):\n"
                        + mailer.link(VERIFY_PAGE, token) + "\n\n"
                        + "Bu isteği sen yapmadıysan bu e-postayı yok say; hiçbir şey değişmez." + SIGNATURE);
    }

    /** To an address another account asked to move to, while it already has an account (no link: nothing changes). */
    MailMessage emailChangeAttemptOnExistingAccount(String to) {
        return new MailMessage(to, "SameDesk: bu adresle zaten hesabın var",
                "Merhaba,\n\n"
                        + "Bir SameDesk hesabının e-posta adresini bu adresle değiştirme isteği geldi, ama bu adresle "
                        + "zaten bir hesap var; değişiklik yapılmadı.\n"
                        + "Sen denediysen önce diğer hesabın adresini değiştir ya da o hesapla giriş yap. Sen "
                        + "denemediysen bu e-postayı yok say; hesabında hiçbir şey değişmedi." + SIGNATURE);
    }

    MailMessage emailChangeRequested(String to, String username, String newEmail) {
        return new MailMessage(to, "SameDesk e-posta değişikliği istendi",
                "Merhaba " + username + ",\n\n"
                        + "Hesabının e-posta adresini " + newEmail + " olarak değiştirme isteği geldi. Değişiklik, yeni "
                        + "adrese giden bağlantı açılınca olur.\n"
                        + "Bunu sen yapmadıysan şifreni değiştir: " + mailer.page(FORGOT_PAGE) + SIGNATURE);
    }

    MailMessage emailChanged(String to, String username, String newEmail) {
        return new MailMessage(to, "SameDesk e-posta adresin değişti",
                "Merhaba " + username + ",\n\n"
                        + "Hesabının e-posta adresi " + newEmail + " oldu. Bu adres artık giriş için kullanılmaz.\n"
                        + "Bunu sen yapmadıysan SameDesk ekibine haber ver." + SIGNATURE);
    }

    MailMessage accountDeleted(String to, String username) {
        return new MailMessage(to, "SameDesk hesabın silindi",
                "Merhaba " + username + ",\n\n"
                        + "SameDesk hesabın ve kişisel verilerin silindi. Bu adresle yeniden kaydolabilirsin." + SIGNATURE);
    }
}
