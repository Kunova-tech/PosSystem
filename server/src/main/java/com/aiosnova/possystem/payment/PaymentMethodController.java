package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.payment.PaymentModels.PaymentMethod;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("database")
@RequestMapping("/api/{ownerType:companies|groups}/{ownerId}/payment-methods")
public class PaymentMethodController {
    private final PosCatalogService catalogs;
    private final PaymentMethodService methods;
    private final PaymentMethodReadService reads;

    public PaymentMethodController(PosCatalogService catalogs, PaymentMethodService methods, PaymentMethodReadService reads) {
        this.catalogs = catalogs;
        this.methods = methods;
        this.reads = reads;
    }

    private Long catalog(String ownerType, Long ownerId) {
        return ("companies".equals(ownerType) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId)).id();
    }

    @GetMapping
    public ResponseEntity<List<PaymentMethod>> list(@PathVariable String ownerType, @PathVariable Long ownerId,
                                                    @RequestParam(defaultValue = "false") boolean activeOnly) {
        var rows = "companies".equals(ownerType) ? reads.listForCompany(ownerId, activeOnly)
                : reads.listForGroup(ownerId, activeOnly);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(rows);
    }

    @GetMapping("/{id}")
    public ResponseEntity<PaymentMethod> find(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(methods.find(catalog(ownerType, ownerId), id));
    }

    @PostMapping
    public ResponseEntity<PaymentMethod> create(@PathVariable String ownerType, @PathVariable Long ownerId,
                                                @Valid @RequestBody PaymentMethodRequest request) {
        var method = methods.create(catalog(ownerType, ownerId), request);
        return ResponseEntity.created(URI.create("/api/" + ownerType + "/" + ownerId + "/payment-methods/" + method.id())).body(method);
    }

    @PutMapping("/{id}")
    public PaymentMethod update(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id,
                                @Valid @RequestBody PaymentMethodRequest request) {
        return methods.update(catalog(ownerType, ownerId), id, request);
    }

    @PutMapping("/{id}/active")
    public PaymentMethod setActive(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id,
                                   @Valid @RequestBody PaymentMethodRequest.Status request) {
        return methods.setActive(catalog(ownerType, ownerId), id, request.active());
    }

    @PutMapping("/order")
    public List<PaymentMethod> reorder(@PathVariable String ownerType, @PathVariable Long ownerId,
                                       @Valid @RequestBody PaymentMethodRequest.Reorder request) {
        return methods.reorder(catalog(ownerType, ownerId), request.orderedIds());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id) {
        methods.delete(catalog(ownerType, ownerId), id);
    }

    @ExceptionHandler(PaymentMethodService.Conflict.class)
    public ResponseEntity<Map<String, String>> conflict(PaymentMethodService.Conflict error) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("code", error.code, "message", error.getReason()));
    }

    @ExceptionHandler(BadSqlGrammarException.class)
    public ResponseEntity<Void> unavailableSchema(BadSqlGrammarException error) {
        if (!"42S02".equals(error.getSQLException().getSQLState())) throw error;
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build();
    }
}
