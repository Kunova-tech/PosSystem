package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.account.PosSessionService;
import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.payment.PaymentResponses.Checkout;
import com.aiosnova.possystem.payment.PaymentResponses.HistoryPage;
import com.aiosnova.possystem.payment.PaymentResponses.Receipt;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("database")
@RequestMapping("/api/{ownerType:companies|groups}/{ownerId}/payments")
public class PaymentController {
    private final PosCatalogService catalogs;
    private final PaymentService payments;
    private final PaymentHistoryService history;

    public PaymentController(PosCatalogService catalogs, PaymentService payments, PaymentHistoryService history) {
        this.catalogs = catalogs;
        this.payments = payments;
        this.history = history;
    }

    private Long catalog(String ownerType, Long ownerId) {
        return ("companies".equals(ownerType) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId)).id();
    }

    @GetMapping
    public ResponseEntity<HistoryPage> list(@PathVariable String ownerType, @PathVariable Long ownerId,
            @RequestParam(defaultValue = "") String keyword,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate dateFrom,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate dateTo,
            @RequestParam(required = false) Long paymentMethodId,
            @RequestParam(required = false) PaymentHistoryService.Kind kind,
            @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "10") int size) {
        return noStore(history.list(ownerType, ownerId, keyword.strip(), dateFrom, dateTo, paymentMethodId, kind, page, size));
    }

    @PostMapping("/checkout/{tableId}")
    public ResponseEntity<Checkout> checkout(@PathVariable String ownerType, @PathVariable Long ownerId,
                                             @PathVariable Long tableId) {
        return noStore(payments.checkout(ownerType, ownerId, tableId));
    }

    @PostMapping
    public ResponseEntity<Receipt> settle(@PathVariable String ownerType, @PathVariable Long ownerId,
                                          @RequestAttribute(name = "posActor", required = false) PosSessionService.Actor actor,
                                          @Valid @RequestBody PaymentRequest request) {
        Long catalogId = catalog(ownerType, ownerId);
        return noStore(payments.settle(catalogId, PaymentCashier.resolve(catalogId, actor), request));
    }

    @GetMapping("/by-request/{key}")
    public ResponseEntity<Receipt> byRequest(@PathVariable String ownerType, @PathVariable Long ownerId,
                                             @RequestAttribute(name = "posActor", required = false) PosSessionService.Actor actor,
                                             @PathVariable UUID key) {
        Long catalogId = catalog(ownerType, ownerId);
        return noStore(payments.byRequest(catalogId, PaymentCashier.resolve(catalogId, actor), key));
    }

    @GetMapping("/{id}")
    public ResponseEntity<Receipt> byId(@PathVariable String ownerType, @PathVariable Long ownerId,
                                        @PathVariable UUID id) {
        return noStore(payments.byId(catalog(ownerType, ownerId), id));
    }

    private static <T> ResponseEntity<T> noStore(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }

    // A lookup may race an in-flight payment. Never cache a temporary 404.
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<?> problem(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).cacheControl(CacheControl.noStore()).body(error.getBody());
    }

    @ExceptionHandler(BadSqlGrammarException.class)
    public ResponseEntity<Void> unavailableSchema(BadSqlGrammarException error) {
        if (!"42S02".equals(error.getSQLException().getSQLState())) throw error;
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).cacheControl(CacheControl.noStore()).build();
    }
}
