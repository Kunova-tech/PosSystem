package com.aiosnova.possystem.order;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Component
@Profile("database")
public class OrderUpdates {
    private final OrderSocket socket;
    public OrderUpdates(OrderSocket socket) { this.socket = socket; }
    public void changed(Long catalogId) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) return;
        boolean registered = TransactionSynchronizationManager.getSynchronizations().stream()
                .anyMatch(sync -> sync instanceof Update update && update.catalogId.equals(catalogId));
        if (!registered) TransactionSynchronizationManager.registerSynchronization(new Update(catalogId));
    }
    private class Update implements TransactionSynchronization {
        private final Long catalogId;
        Update(Long catalogId) { this.catalogId = catalogId; }
        @Override public void afterCommit() { socket.changed(catalogId); }
    }
}
