package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.account.PosSessionService;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

public record PaymentCashier(String id, String name) {
    public static final PaymentCashier DEMO = new PaymentCashier("demo", "Demo User");

    static PaymentCashier resolve(Long catalogId, PosSessionService.Actor actor) {
        if (actor == null) return DEMO; // Private management demo bypasses PosRuntimeFilter.
        if (!catalogId.equals(actor.catalogId()) || actor.accountId() == null || actor.accountId() <= 0) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return new PaymentCashier("pos:" + actor.accountId(), actor.name());
    }

    void requireOwner(String savedId) {
        if (!id.equals(savedId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    public PaymentCashier {
        if (id == null || id.isBlank() || id.length() > 100
                || name == null || name.isBlank() || name.length() > 150) {
            throw new IllegalArgumentException("Invalid cashier identity.");
        }
    }
}
