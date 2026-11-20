package vn.vietjourney;

import jakarta.mail.MessagingException;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import java.util.List;

import static vn.vietjourney.Data.*;

@Component
final class TripMail {
    private static final Logger log = LoggerFactory.getLogger(TripMail.class);
    private final ObjectProvider<JavaMailSender> senders;
    private final String host;
    private final String from;
    private final boolean testMode;

    TripMail(ObjectProvider<JavaMailSender> senders, @Value("${spring.mail.host:}") String host,
             @Value("${SMTP_FROM:}") String from, @Value("${SMTP_TEST_MODE:false}") boolean testMode) {
        this.senders = senders;
        this.host = host.strip();
        this.from = from.strip();
        this.testMode = testMode;
    }

    boolean configured() {
        return !host.isEmpty() && (!testMode || List.of("localhost", "127.0.0.1", "::1").contains(host))
            && TourRules.validEmail(from) && senders.getIfAvailable() != null;
    }

    boolean testMode() {
        return testMode;
    }

    String send(Document trip, String recipient, long revision) {
        var sender = senders.getObject();
        var itinerary = object(trip.get("itinerary"));
        String title = text(itinerary.get("title"), 200).replaceAll("[\\p{Cntrl}]+", " ");
        try {
            var message = sender.createMimeMessage();
            var mail = new MimeMessageHelper(message, true, "UTF-8");
            mail.setFrom(from);
            mail.setTo(recipient);
            mail.setSubject("Vietjourney · " + title);
            var content = TripMailContent.render(trip, title, revision);
            mail.setText(content.plain(), content.html());
            sender.send(message);
            return "sent";
        } catch (MessagingException | MailAuthenticationException e) {
            log.warn("Trip email preparation or SMTP authentication failed ({})", e.getClass().getSimpleName());
            return "failed";
        } catch (MailException e) {
            log.warn("SMTP did not confirm the trip email ({})", e.getClass().getSimpleName());
            return "unknown";
        }
    }
}
