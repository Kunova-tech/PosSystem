package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import com.aiosnova.possystem.payment.PaymentModels.PaymentMethod;
import jakarta.validation.Validator;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
@Transactional(readOnly = true)
public class PaymentValidationService {
    public record CalculatedTender(Long paymentMethodId, String methodName, MethodType methodType,
                                   BigDecimal appliedAmount, BigDecimal receivedAmount) {
        public BigDecimal changeAmount() {
            return receivedAmount.subtract(appliedAmount);
        }
    }

    public record Calculation(String tableName, BigDecimal totalAmount, List<CalculatedTender> tenders) {
        public Calculation {
            tenders = List.copyOf(tenders);
        }

        public BigDecimal changeAmount() {
            return tenders.isEmpty() ? BigDecimal.ZERO.setScale(2) : tenders.getLast().changeAmount();
        }
    }

    private final Validator validator;
    private final PaymentSelectionRepository selections;
    private final PaymentMethodRepository methods;

    public PaymentValidationService(Validator validator, PaymentSelectionRepository selections,
                                    PaymentMethodRepository methods) {
        this.validator = validator;
        this.selections = selections;
        this.methods = methods;
    }

    void validateRequest(PaymentRequest request) {
        if (request == null || !validator.validate(request).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid checkout selection or payment details.");
        }
    }

    public Calculation validateAndCalculate(Long catalogId, PaymentRequest request) {
        validateRequest(request);
        return calculateValidated(catalogId, request);
    }

    Calculation calculateValidated(Long catalogId, PaymentRequest request) {
        var portions = selections.unpaid(catalogId, request);
        var versions = new HashMap<UUID, Integer>();
        for (var unit : request.units()) versions.put(unit.id(), unit.version());

        BigDecimal total = BigDecimal.ZERO.setScale(2);
        for (var portion : portions) {
            if (!versions.remove(portion.id(), portion.version())) throw staleSelection();
            // The stored unit price already includes all selected options and open item overrides.
            total = total.add(portion.price());
        }
        if (!versions.isEmpty()) throw staleSelection();
        if (total.compareTo(request.totalAmount()) != 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Checkout total has changed. Refresh the order.");
        }
        return new Calculation(portions.getFirst().tableName(), total, calculateTenders(catalogId, total, request.tenders()));
    }

    private List<CalculatedTender> calculateTenders(Long catalogId, BigDecimal remaining,
                                                   List<PaymentRequest.Tender> tenders) {
        if (tenders.isEmpty()) return List.of();
        var active = new HashMap<Long, PaymentMethod>();
        for (var method : methods.list(catalogId, true)) active.put(method.id(), method);

        var result = new ArrayList<CalculatedTender>();
        for (var tender : tenders) {
            // Only completed legacy retries can omit the name.
            if (tender.expectedMethodName() == null || tender.expectedMethodName().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment method name is required.");
            }
            var method = active.get(tender.paymentMethodId());
            if (method == null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Payment method unavailable. Refresh payment methods.");
            }
            if (method.methodType() != tender.expectedMethodType()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Payment method type changed. Check any money already collected before retrying.");
            }
            if (!method.name().equals(tender.expectedMethodName())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Payment method name changed. Check any money already collected before retrying.");
            }
            var applied = tender.appliedAmount().setScale(2);
            var received = tender.receivedAmount().setScale(2);
            remaining = remaining.subtract(applied);
            if (remaining.signum() < 0 || received.compareTo(applied) < 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Applied amount exceeds the balance or amount received.");
            }
            if (received.compareTo(applied) > 0 && (method.methodType() != MethodType.CASH || remaining.signum() != 0)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only the final cash tender can give change.");
            }
            result.add(new CalculatedTender(method.id(), method.name(), method.methodType(), applied, received));
        }
        if (remaining.signum() != 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment does not cover the selected portions.");
        }
        return result;
    }

    private static ResponseStatusException staleSelection() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Table session or selected portions changed. Refresh the order.");
    }
}
