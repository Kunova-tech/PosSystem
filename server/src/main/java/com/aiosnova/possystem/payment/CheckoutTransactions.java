package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.payment.PaymentResponses.Checkout;
import com.aiosnova.possystem.payment.PaymentSelectionRepository.SessionLink;
import com.aiosnova.possystem.table.DiningTableService;
import com.aiosnova.possystem.table.TableSessionService;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
public class CheckoutTransactions {
    public record ReadResult(Long catalogId, Optional<Checkout> checkout) {}

    private final PosCatalogService catalogs;
    private final DiningTableService tables;
    private final TableSessionService sessions;
    private final PaymentMethodRepository methods;
    private final PaymentSelectionRepository selections;

    public CheckoutTransactions(PosCatalogService catalogs, DiningTableService tables, TableSessionService sessions,
                                PaymentMethodRepository methods, PaymentSelectionRepository selections) {
        this.catalogs = catalogs;
        this.tables = tables;
        this.sessions = sessions;
        this.methods = methods;
        this.selections = selections;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public ReadResult read(String ownerType, Long ownerId, Long tableId) {
        Long catalogId = switch (ownerType) {
            case "companies" -> catalogs.findForCompany(ownerId).id();
            case "groups" -> catalogs.findForGroup(ownerId).id();
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid catalog owner.");
        };
        if (tableId <= 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid table ID.");
        return new ReadResult(catalogId, load(catalogId, tableId, false));
    }

    @Transactional
    public Checkout linkLegacy(Long catalogId, Long tableId) {
        if (!methods.lockCatalog(catalogId)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog not found.");
        return load(catalogId, tableId, true).orElseThrow();
    }

    private Optional<Checkout> load(Long catalogId, Long tableId, boolean locked) {
        var table = tables.find(catalogId, tableId);
        if (!"ACTIVE".equals(table.status())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Select an active table.");
        }
        List<SessionLink> links = List.of();
        if (sessions.available()) {
            links = selections.unpaidSessions(catalogId, tableId);
        } else if (selections.hasUnpaid(catalogId, tableId)) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Payment schema unavailable.");
        }
        if (links.isEmpty()) {
            return Optional.of(new Checkout(tableId, table.name(), null, BigDecimal.ZERO.setScale(2), List.of()));
        }
        String session = null;
        boolean needsLink = false;
        for (var link : links) {
            if (link.sessionId() == null) {
                needsLink = true;
            } else if (!link.open() || session != null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Check the open session for this table.");
            } else {
                session = link.sessionId();
            }
        }
        if (needsLink) {
            if (!locked) return Optional.empty();
            session = sessions.attachUnpaid(catalogId, tableId);
        }
        var units = selections.checkoutUnits(catalogId, tableId, session);
        if (units.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "No portions in the open session.");
        return Optional.of(new Checkout(tableId, table.name(), session, PaymentResponses.total(units), units));
    }
}
