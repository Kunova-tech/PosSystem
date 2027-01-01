package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.payment.PaymentModels.PaymentMethod;
import java.util.HashSet;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
@Transactional(readOnly = true)
public class PaymentMethodService {
    private final PaymentMethodRepository repository;

    public PaymentMethodService(PaymentMethodRepository repository) {
        this.repository = repository;
    }

    public List<PaymentMethod> list(Long catalogId, boolean activeOnly) {
        return repository.list(catalogId, activeOnly);
    }

    public PaymentMethod find(Long catalogId, Long id) {
        if (id == null || id <= 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment method ID.");
        return repository.find(catalogId, id).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment method not found."));
    }

    @Transactional
    public PaymentMethod create(Long catalogId, PaymentMethodRequest request) {
        lockCatalog(catalogId);
        try {
            return find(catalogId, repository.insert(catalogId, request));
        } catch (DuplicateKeyException ex) {
            throw new Conflict("DUPLICATE_NAME", "Payment method name is already in use.");
        }
    }

    @Transactional
    public PaymentMethod update(Long catalogId, Long id, PaymentMethodRequest request) {
        lockCatalog(catalogId);
        find(catalogId, id);
        try {
            repository.update(catalogId, id, request);
        } catch (DuplicateKeyException ex) {
            throw new Conflict("DUPLICATE_NAME", "Payment method name is already in use.");
        }
        return find(catalogId, id);
    }

    @Transactional
    public PaymentMethod setActive(Long catalogId, Long id, boolean active) {
        lockCatalog(catalogId);
        var method = find(catalogId, id);
        if (method.active() == active) return method;
        if (!active && repository.list(catalogId, true).size() == 1) {
            throw new Conflict("LAST_ACTIVE", "Keep at least one active payment method.");
        }
        repository.setActive(catalogId, id, active);
        return find(catalogId, id);
    }

    @Transactional
    public List<PaymentMethod> reorder(Long catalogId, List<Long> orderedIds) {
        lockCatalog(catalogId);
        var ids = new HashSet<>(orderedIds);
        if (ids.size() != orderedIds.size() || ids.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide distinct payment method IDs.");
        }
        var current = repository.list(catalogId, false);
        if (current.size() != ids.size() || current.stream().anyMatch(method -> !ids.contains(method.id()))) {
            throw new Conflict("STALE_ORDER", "Refresh and reorder all payment methods, including inactive ones.");
        }
        repository.reorder(catalogId, orderedIds);
        return repository.list(catalogId, false);
    }

    @Transactional
    public void delete(Long catalogId, Long id) {
        lockCatalog(catalogId);
        if (find(catalogId, id).active()) throw new Conflict("STILL_ACTIVE", "Deactivate the payment method before deleting it.");
        if (repository.inUse(catalogId, id)) throw new Conflict("IN_USE", "Payment history references this method. Keep it inactive.");
        repository.delete(catalogId, id);
    }

    // Serialize changes to membership, order and the last active method with checkout.
    private void lockCatalog(Long catalogId) {
        if (!repository.lockCatalog(catalogId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog not found.");
        }
    }

    static final class Conflict extends ResponseStatusException {
        final String code;

        Conflict(String code, String message) {
            super(HttpStatus.CONFLICT, message);
            this.code = code;
        }
    }
}
