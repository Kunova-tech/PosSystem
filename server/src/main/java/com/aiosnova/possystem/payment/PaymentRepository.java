package com.aiosnova.possystem.payment;

import static com.aiosnova.possystem.payment.PaymentModels.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

@Repository
@Profile("database")
public class PaymentRepository {
    private final JdbcTemplate jdbc;

    public PaymentRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static final Logger log = LoggerFactory.getLogger(PaymentRepository.class);
    private static final JsonMapper JSON = JsonMapper.builder()
            .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();
    private static final String CONTACT = ", c.address, c.phone, c.email, c.logo";
    private static final String REGISTRATION = ", c.ssm_registration_no, c.old_registration_no, c.sst_registration_no";

    record SettlementContext(String merchantName, Instant paidAt, ReceiptProfile profile) {}

    SettlementContext settlementContext(Long catalogId) {
        // Keep checkout available during the V35/V36 company profile rollout.
        for (String fields : new String[]{CONTACT + REGISTRATION, CONTACT}) {
            try {
                return settlementContext(catalogId, fields);
            } catch (BadSqlGrammarException error) {
                if (!"42S22".equals(error.getSQLException().getSQLState())) throw error;
            }
        }
        return settlementContext(catalogId, "");
    }

    private SettlementContext settlementContext(Long catalogId, String fields) {
        return jdbc.query("""
                SELECT COALESCE(c.name, g.name), UNIX_TIMESTAMP(), c.id AS profile_id %s
                FROM pos_catalogs p
                LEFT JOIN companies c ON p.company_id = c.id AND c.status = 'ACTIVE'
                LEFT JOIN company_groups g ON p.group_id = g.id AND g.status = 'ACTIVE'
                WHERE p.id = ? AND (c.id IS NOT NULL OR g.id IS NOT NULL)
                """.formatted(fields), (rs, row) -> {
            boolean registered = fields.endsWith(REGISTRATION);
            var profile = fields.isEmpty() || rs.getObject("profile_id") == null ? null : new ReceiptProfile(
                    rs.getString("address"), rs.getString("phone"), rs.getString("email"), rs.getString("logo"),
                    registered ? rs.getString("ssm_registration_no") : null,
                    registered ? rs.getString("old_registration_no") : null,
                    registered ? rs.getString("sst_registration_no") : null);
            return new SettlementContext(rs.getString(1), Instant.ofEpochSecond(rs.getLong(2)), profile);
        }, catalogId).stream().findFirst().orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Active catalog not found."));
    }

    Optional<Payment> findByKey(Long catalogId, String key) {
        return find(catalogId, "p.request_key", key);
    }

    Optional<Payment> findById(Long catalogId, String id) {
        return find(catalogId, "p.id", id);
    }

    // Return the logo once per receipt, including zero-value receipts with no tender.
    private static ReceiptProfile readProfile(String paymentId, String snapshot, String logo) {
        if (snapshot == null) return null;
        try {
            var saved = JSON.readValue(snapshot, ReceiptProfileSnapshot.class);
            if (saved != null) return saved.restore(logo);
        } catch (JacksonException invalidSnapshot) {
            // Parser messages can contain company contact details.
        }
        log.warn("Omitting unreadable receipt profile for payment {}", paymentId);
        return null;
    }

    private Optional<Payment> find(Long catalogId, String column, String value) {
        return jdbc.query("""
                SELECT p.*, CASE WHEN t.display_order = 1 OR t.id IS NULL THEN l.logo END AS saved_logo,
                       t.id AS tender_id, t.payment_method_id, t.method_name, t.method_type,
                       t.applied_amount, t.received_amount, t.display_order, t.created_at AS tender_created_at
                FROM pos_payments p
                LEFT JOIN pos_receipt_logos l ON l.catalog_id = p.catalog_id AND l.logo_hash = p.receipt_logo_hash
                LEFT JOIN pos_payment_tenders t
                  ON p.catalog_id = t.catalog_id AND p.id = t.payment_id
                WHERE p.catalog_id = ? AND %s = ? ORDER BY t.display_order
                """.formatted(column), rs -> {
            if (!rs.next()) return Optional.<Payment>empty();
            String key = rs.getString("request_key");
            String id = rs.getString("id");
            String session = rs.getString("session_id");
            String fingerprint = rs.getString("request_fingerprint");
            String receipt = rs.getString("receipt_number");
            var total = rs.getBigDecimal("total_amount");
            String table = rs.getString("table_name");
            String merchant = rs.getString("merchant_name");
            String snapshot = rs.getString("receipt_profile_snapshot");
            var profile = readProfile(id, snapshot, rs.getString("saved_logo"));
            String cashierId = rs.getString("cashier_id");
            String cashierName = rs.getString("cashier_name");
            String reason = rs.getString("zero_amount_reason");
            var paidAt = rs.getObject("paid_at", LocalDateTime.class).toInstant(ZoneOffset.UTC);
            var tenders = new ArrayList<PaymentTender>();
            do {
                Long tenderId = rs.getObject("tender_id", Long.class);
                if (tenderId != null) {
                    tenders.add(new PaymentTender(tenderId, catalogId, id, rs.getLong("payment_method_id"),
                            rs.getString("method_name"), MethodType.valueOf(rs.getString("method_type")),
                            rs.getBigDecimal("applied_amount"), rs.getBigDecimal("received_amount"),
                            rs.getInt("display_order"), rs.getObject("tender_created_at", LocalDateTime.class).toInstant(ZoneOffset.UTC)));
                }
            } while (rs.next());
            return Optional.of(new Payment(id, catalogId, session, key, fingerprint, receipt, total, table, merchant,
                    profile, cashierId, cashierName, reason, paidAt, tenders));
        }, catalogId, value);
    }

    // Checkout may link legacy units, but must never open a new visit for a stale request.
    void linkLegacyUnits(Long catalogId, Long tableId, String sessionId) {
        jdbc.update("""
                UPDATE pos_order_units SET session_id = ?
                WHERE catalog_id = ? AND table_id = ? AND session_id IS NULL AND payment_status = 'UNPAID'
                AND EXISTS (SELECT 1 FROM pos_table_sessions
                            WHERE catalog_id = ? AND table_id = ? AND id = ? AND status = 'OPEN')
                """, sessionId, catalogId, tableId, catalogId, tableId, sessionId);
    }

    String nextReceipt(Long catalogId, LocalDate day) {
        jdbc.update("""
                INSERT INTO pos_receipt_daily_sequences (catalog_id, receipt_date, last_sequence)
                VALUES (?, ?, 0) ON DUPLICATE KEY UPDATE last_sequence = last_sequence
                """, catalogId, day);
        int current = jdbc.queryForObject("""
                SELECT last_sequence FROM pos_receipt_daily_sequences
                WHERE catalog_id = ? AND receipt_date = ? FOR UPDATE
                """, Integer.class, catalogId, day);
        if (current >= 9999) throw new ResponseStatusException(HttpStatus.CONFLICT, "Daily receipt number limit reached.");
        jdbc.update("UPDATE pos_receipt_daily_sequences SET last_sequence = ? WHERE catalog_id = ? AND receipt_date = ?",
                current + 1, catalogId, day);
        return "R" + day.format(DateTimeFormatter.BASIC_ISO_DATE) + String.format(Locale.ROOT, "%04d", current + 1);
    }

    private byte[] saveLogo(Long catalogId, String logo) {
        if (logo == null || logo.isBlank()) return null;
        byte[] hash;
        try {
            hash = MessageDigest.getInstance("SHA-256").digest(logo.getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
        jdbc.update("""
                INSERT INTO pos_receipt_logos (catalog_id, logo_hash, logo)
                VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE logo_hash = logo_hash
                """, catalogId, hash, logo);
        return hash;
    }

    void insert(Payment payment) {
        var profile = payment.profile();
        String snapshot = profile == null ? null : JSON.writeValueAsString(ReceiptProfileSnapshot.capture(profile));
        byte[] logoHash = profile == null ? null : saveLogo(payment.catalogId(), profile.logo());
        // MySQL DATETIME has no offset. Bind UTC wall time explicitly, independent of the JVM zone.
        jdbc.update("""
                INSERT INTO pos_payments (id, catalog_id, session_id, request_key, request_fingerprint, receipt_number,
                    total_amount, table_name, merchant_name, cashier_id, cashier_name, zero_amount_reason, paid_at,
                    receipt_profile_snapshot, receipt_logo_hash)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, payment.id(), payment.catalogId(), payment.sessionId(), payment.requestKey(), payment.requestFingerprint(),
                payment.receiptNumber(), payment.totalAmount(), payment.tableName(), payment.merchantName(),
                payment.cashierId(), payment.cashierName(), payment.zeroAmountReason(),
                LocalDateTime.ofInstant(payment.paidAt(), ZoneOffset.UTC), snapshot, logoHash);
        if (!payment.tenders().isEmpty()) {
            jdbc.batchUpdate("""
                    INSERT INTO pos_payment_tenders (catalog_id, payment_id, payment_method_id, method_name, method_type,
                        applied_amount, received_amount, display_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, payment.tenders().stream().map(t -> new Object[]{t.catalogId(), t.paymentId(), t.paymentMethodId(),
                    t.methodName(), t.methodType().name(), t.appliedAmount(), t.receivedAmount(), t.displayOrder(),
                    LocalDateTime.ofInstant(t.createdAt(), ZoneOffset.UTC)}).toList());
        }
    }

    void markPaid(Long catalogId, PaymentRequest request, String paymentId, Instant paidAt) {
        var updatedAt = LocalDateTime.ofInstant(paidAt, ZoneOffset.UTC);
        int[] counts = jdbc.batchUpdate("""
                UPDATE pos_order_units SET payment_status = 'PAID', payment_id = ?,
                    version = version + 1, updated_at = ?
                WHERE catalog_id = ? AND table_id = ? AND session_id = ? AND id = ? AND version = ?
                    AND payment_status = 'UNPAID' AND payment_id IS NULL
                """, request.units().stream().map(unit -> new Object[]{paymentId, updatedAt, catalogId, request.tableId(),
                request.sessionId().toString(), unit.id().toString(), unit.version()}).toList());
        for (int count : counts) {
            if (count != 1) throw new ResponseStatusException(HttpStatus.CONFLICT, "Selected portion changed. Refresh the order.");
        }
    }
}
