package com.aiosnova.possystem.payment;

import static com.aiosnova.possystem.payment.PaymentResponses.*;

import com.aiosnova.possystem.payment.PaymentModels.Payment;
import java.math.BigDecimal;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
@Transactional(readOnly = true)
public class PaymentService {
    private final CheckoutTransactions checkouts;
    private final PaymentSelectionRepository selections;
    private final PaymentRepository payments;
    private final PaymentTransactionService transactions;

    public PaymentService(CheckoutTransactions checkouts, PaymentSelectionRepository selections, PaymentRepository payments,
                          PaymentTransactionService transactions) {
        this.checkouts = checkouts;
        this.selections = selections;
        this.payments = payments;
        this.transactions = transactions;
    }

    // End the read snapshot before waiting for a writer. The locked retry must see its commit.
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public Checkout checkout(String ownerType, Long ownerId, Long tableId) {
        var result = checkouts.read(ownerType, ownerId, tableId);
        return result.checkout().orElseGet(() -> checkouts.linkLegacy(result.catalogId(), tableId));
    }

    @Transactional
    public Receipt settle(Long catalogId, PaymentCashier cashier, PaymentRequest request) {
        return receipt(transactions.settle(catalogId, cashier, request));
    }

    public Receipt byRequest(Long catalogId, PaymentCashier cashier, UUID key) {
        var saved = payments.findByKey(catalogId, key.toString()).orElseThrow(PaymentService::missing);
        cashier.requireOwner(saved.cashierId());
        return receipt(saved);
    }

    public Receipt byId(Long catalogId, UUID id) {
        return receipt(payments.findById(catalogId, id.toString()).orElseThrow(PaymentService::missing));
    }

    private Receipt receipt(Payment payment) {
        var units = selections.receiptUnits(payment.catalogId(), payment.sessionId(), payment.id());
        if (units.isEmpty() || total(units).compareTo(payment.totalAmount()) != 0) {
            throw new IllegalStateException("Receipt portions do not match the payment.");
        }
        var tenders = payment.tenders().stream().map(t -> new Tender(t.paymentMethodId(), t.methodName(),
                t.methodType(), t.appliedAmount(), t.receivedAmount(), t.changeAmount())).toList();
        var received = tenders.stream().map(Tender::receivedAmount).reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
        return new Receipt(payment.id(), payment.receiptNumber(), payment.sessionId(), payment.merchantName(),
                payment.profile() == null ? null : payment.profile().address(), payment.profile(),
                payment.tableName(), payment.cashierName(), payment.paidAt(), payment.zeroAmountReason(),
                payment.totalAmount(), received, received.subtract(payment.totalAmount()), tenders, units,
                transactions.orderTimeZone());
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment not found.");
    }
}
