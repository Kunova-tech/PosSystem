package com.aiosnova.possystem.order;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
public class OrderNumbers {
    private final JdbcTemplate jdbc;
    private final Clock clock;
    @Autowired
    public OrderNumbers(JdbcTemplate jdbc, @Value("${possystem.order-time-zone:Asia/Kuala_Lumpur}") String timeZone) {
        this(jdbc, Clock.system(ZoneId.of(timeZone)));
    }
    OrderNumbers(JdbcTemplate jdbc, Clock clock) { this.jdbc = jdbc; this.clock = clock; }

    // Called inside the order transaction, so allocation and saving roll back together.
    public String next() {
        LocalDate day = LocalDate.now(clock);
        jdbc.update("INSERT INTO pos_order_daily_sequences (order_date, last_sequence) VALUES (?, 0) ON DUPLICATE KEY UPDATE last_sequence = last_sequence", day);
        int current = jdbc.queryForObject("SELECT last_sequence FROM pos_order_daily_sequences WHERE order_date = ? FOR UPDATE", Integer.class, day);
        if (current >= 9999) throw new ResponseStatusException(HttpStatus.CONFLICT, "Daily order number limit reached.");
        int next = current + 1;
        jdbc.update("UPDATE pos_order_daily_sequences SET last_sequence = ? WHERE order_date = ?", next, day);
        return day.format(DateTimeFormatter.BASIC_ISO_DATE) + String.format(Locale.ROOT, "%04d", next);
    }
}
