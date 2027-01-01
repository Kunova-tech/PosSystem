package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.payment.PaymentResponses.HistoryPage;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
public class PaymentHistoryService {
    public enum Kind { MIXED, FREE }

    private final PosCatalogService catalogs;
    private final PaymentHistoryRepository repository;
    private final ZoneId orderZone;

    public PaymentHistoryService(PosCatalogService catalogs, PaymentHistoryRepository repository,
            @Value("${possystem.order-time-zone:Asia/Kuala_Lumpur}") String timeZone) {
        this.catalogs = catalogs;
        this.repository = repository;
        this.orderZone = ZoneId.of(timeZone);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public HistoryPage list(String ownerType, Long ownerId, String keyword, LocalDate from, LocalDate to,
                            Long methodId, Kind kind, int page, int size) {
        if (page < 1 || size < 1 || size > 100 || keyword.length() > 255 || (methodId != null && methodId <= 0)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment history filters or pagination.");
        }
        if (invalidDate(from) || invalidDate(to) || (from != null && to != null && from.isAfter(to))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment history date range.");
        }
        Long catalogId = switch (ownerType) {
            case "companies" -> catalogs.findForCompany(ownerId).id();
            case "groups" -> catalogs.findForGroup(ownerId).id();
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid catalog owner.");
        };
        return repository.list(catalogId, keyword, from == null ? null : midnightUtc(from),
                to == null ? null : midnightUtc(to.plusDays(1)), methodId, kind, page, size, orderZone.getId());
    }

    private boolean invalidDate(LocalDate date) {
        return date != null && (date.getYear() < 1001 || date.getYear() > 9998);
    }

    private LocalDateTime midnightUtc(LocalDate date) {
        return LocalDateTime.ofInstant(date.atStartOfDay(orderZone).toInstant(), ZoneOffset.UTC);
    }
}
