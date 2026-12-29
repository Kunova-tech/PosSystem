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
            throw conflict("Payment method name is already in use.");
        }
    }

    @Transactional
    public PaymentMethod update(Long catalogId, Long id, PaymentMethodRequest request) {
        lockCatalog(catalogId);
        find(catalogId, id);
        try {
            repository.update(catalogId, id, request);
        } catch (DuplicateKeyException ex) {
            throw conflict("Payment method name is already in use.");
        }
        return find(catalogId, id);
    }

    @Transactional
    public PaymentMethod setActive(Long catalogId, Long id, boolean active) {
        lockCatalog(catalogId);
        var method = find(catalogId, id);
        if (method.active() == active) return method;
        if (!active && repository.list(catalogId, true).size() == 1) {
            throw conflict("Keep at least one active payment method.");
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
            throw conflict("Refresh and reorder all payment methods, including inactive ones.");
        }
        repository.reorder(catalogId, orderedIds);
        return repository.list(catalogId, false);
    }

    @Transactional
    public void delete(Long catalogId, Long id) {
        lockCatalog(catalogId);
        if (find(catalogId, id).active()) throw conflict("Deactivate the payment method before deleting it.");
        if (repository.inUse(catalogId, id)) throw conflict("Payment history references this method. Keep it inactive.");
        repository.delete(catalogId, id);
    }

    // Serialize changes to membership, order and the last active method with checkout.
    private void lockCatalog(Long catalogId) {
        if (!repository.lockCatalog(catalogId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog not found.");
        }
    }

    private ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }
}
