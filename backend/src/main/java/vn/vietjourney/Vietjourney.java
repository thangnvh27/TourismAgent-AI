package vn.vietjourney;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class Vietjourney {
    public static void main(String[] args) {
        SpringApplication.run(Vietjourney.class, args);
    }
}
