package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.order.OrderUpdates;
import com.aiosnova.possystem.payment.PaymentModels.Payment;
import com.aiosnova.possystem.payment.PaymentModels.PaymentTender;
import com.aiosnova.possystem.table.TableSessionService;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
public class PaymentTransactionService {
    private final PaymentMethodRepository methods;
    private final PaymentRepository payments;
    private final PaymentValidationService validation;
    private final TableSessionService sessions;
    private final OrderUpdates updates;
    private final ZoneId orderZone;

    public PaymentTransactionService(PaymentMethodRepository methods, PaymentRepository payments,
            PaymentValidationService validation, TableSessionService sessions, OrderUpdates updates,
            @Value("${possystem.order-time-zone:Asia/Kuala_Lumpur}") String timeZone) {
        this.methods = methods;
        this.payments = payments;
        this.validation = validation;
        this.sessions = sessions;
        this.updates = updates;
        this.orderZone = ZoneId.of(timeZone);
    }

    String orderTimeZone() {
        return orderZone.getId();
    }

    @Transactional
    public Payment settle(Long catalogId, PaymentCashier cashier, PaymentRequest request) {
        validation.validateRequest(request);
        String fingerprint = PaymentRequestFingerprint.generate(catalogId, cashier, request);
        String key = request.requestKey().toString();
        if (!methods.lockCatalog(catalogId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog not found.");
        }

        // A successful first attempt may already have closed the visit.
        var previous = payments.findByKey(catalogId, key);
        if (previous.isPresent()) {
            var saved = previous.get();
            cashier.requireOwner(saved.cashierId());
            if (!matchesTenderNames(saved, request) || (!saved.requestFingerprint().equals(fingerprint)
                    && !PaymentRequestFingerprint.matchesLegacy(saved, cashier, request))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Request key already used for a different checkout.");
            }
            return saved;
        }

        var context = payments.settlementContext(catalogId);
        String session = request.sessionId().toString();
        payments.linkLegacyUnits(catalogId, request.tableId(), session);
        var calculation = validation.calculateValidated(catalogId, request);
        var paidAt = context.paidAt();
        String number = payments.nextReceipt(catalogId, paidAt.atZone(orderZone).toLocalDate());
        String id = UUID.randomUUID().toString();
        var tenders = new ArrayList<PaymentTender>();
        for (var tender : calculation.tenders()) {
            tenders.add(new PaymentTender(null, catalogId, id, tender.paymentMethodId(), tender.methodName(),
                    tender.methodType(), tender.appliedAmount(), tender.receivedAmount(), tenders.size() + 1, paidAt));
        }
        payments.insert(new Payment(id, catalogId, session, key, fingerprint, number, calculation.totalAmount(),
                calculation.tableName(), context.merchantName(), context.profile(), cashier.id(), cashier.name(),
                request.zeroAmountReason(), paidAt, tenders));
        payments.markPaid(catalogId, request, id, paidAt);
        sessions.reconcileAfterRemoval(catalogId, request.tableId(), paidAt);
        var saved = payments.findByKey(catalogId, key).orElseThrow();
        updates.changed(catalogId);
        return saved;
    }

    // v1/v2 fingerprints omit names. Compare supplied names to the immutable receipt, not today's catalog.
    private static boolean matchesTenderNames(Payment saved, PaymentRequest request) {
        if (saved.tenders().size() != request.tenders().size()) return false;
        for (int i = 0; i < request.tenders().size(); i++) {
            String name = request.tenders().get(i).expectedMethodName();
            if (name != null && !name.equals(saved.tenders().get(i).methodName())) return false;
        }
        return true;
    }
}
