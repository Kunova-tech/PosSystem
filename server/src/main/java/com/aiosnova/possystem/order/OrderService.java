package com.aiosnova.possystem.order;

import static com.aiosnova.possystem.order.OrderModels.*;
import com.aiosnova.possystem.table.DiningTableService;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
public class OrderService {
    private final JdbcTemplate jdbc;
    private final DiningTableService tables;
    private final OrderPricing pricing;
    private final OrderNumbers numbers;
    public OrderService(JdbcTemplate jdbc, DiningTableService tables, OrderPricing pricing, OrderNumbers numbers) {
        this.jdbc = jdbc; this.tables = tables; this.pricing = pricing; this.numbers = numbers;
    }

    @Transactional
    public Order create(Long catalogId, CreateRequest request) {
        lockCatalog(catalogId);
        String requestKey = request.requestKey().toString();
        var existing = jdbc.queryForList("SELECT id FROM pos_orders WHERE catalog_id = ? AND request_key = ?", catalogId, requestKey);
        if (!existing.isEmpty()) {
            var saved = find(catalogId, existing.getFirst().get("id").toString());
            if (!matchesRequest(saved, request)) throw conflict("This request id was used for a different order.");
            return saved;
        }
        activeTable(catalogId, request.tableId());
        // Verify every portion before inserting anything. Do not trust browser prices or names.
        var cache = new HashMap<UnitRequest, PricedUnit>();
        var units = request.units().stream().map(unit -> cache.computeIfAbsent(unit, key -> pricing.price(catalogId, key))).toList();
        String orderId = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO pos_orders (id, catalog_id, original_table_id, request_key, kitchen_note, order_code) VALUES (?, ?, ?, ?, ?, ?)",
                orderId, catalogId, request.tableId(), requestKey, request.note().strip(), numbers.next());
        for (var unit : units) {
            String id = UUID.randomUUID().toString();
            jdbc.update("INSERT INTO pos_order_units (id, catalog_id, order_id, item_id, item_code, item_name, unit_price, table_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    id, catalogId, orderId, unit.itemId(), unit.code(), unit.name(), unit.price(), request.tableId());
            for (var option : unit.options()) {
                jdbc.update("INSERT INTO pos_order_unit_options (catalog_id, unit_id, class_id, option_id, option_item_id, class_name, option_name, pricing_mode, price) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        catalogId, id, option.classId(), option.optionId(), option.itemId(), option.className(), option.name(), option.pricingMode(), option.price());
            }
        }
        return find(catalogId, orderId);
    }

    // Compare immutable order details, so retries still work after transfers,
    // payment, or menu changes without storing a second copy of the request.
    private boolean matchesRequest(Order saved, CreateRequest request) {
        if (!saved.originalTableId().equals(request.tableId())
                || !saved.note().equals(request.note().strip())
                || saved.units().size() != request.units().size()) return false;
        for (int i = 0; i < saved.units().size(); i++) {
            var unit = saved.units().get(i);
            var input = request.units().get(i);
            if (!unit.itemId().equals(input.itemId()) || unit.price().compareTo(input.expectedPrice()) != 0) return false;
            var selected = input.selections().stream()
                    .flatMap(group -> group.optionIds().stream().map(id -> Map.entry(group.classId(), id)))
                    .toList();
            var stored = unit.options().stream().map(option -> Map.entry(option.classId(), option.optionId())).toList();
            if (selected.size() != stored.size() || !new HashSet<>(selected).equals(new HashSet<>(stored))) return false;
        }
        return true;
    }

    @Transactional(readOnly = true)
    public List<Order> list(Long catalogId) { return load(catalogId, null); }

    @Transactional(readOnly = true)
    public Order find(Long catalogId, String orderId) {
        return load(catalogId, orderId).stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found."));
    }

    @Transactional
    public List<Order> transfer(Long catalogId, TransferRequest request) {
        lockCatalog(catalogId);
        if (request.fromTableId().equals(request.toTableId())) throw conflict("Select a different table.");
        activeTable(catalogId, request.toTableId());
        var unique = new HashSet<UUID>();
        if (request.wholeTable()) {
            var currentIds = new HashSet<>(jdbc.queryForList("SELECT id FROM pos_order_units WHERE catalog_id = ? AND table_id = ? AND payment_status = 'UNPAID'", String.class, catalogId, request.fromTableId()));
            var requestedIds = new HashSet<>(request.units().stream().map(row -> row.id().toString()).toList());
            if (!currentIds.equals(requestedIds)) throw conflict("The table order has changed. Review all portions before moving the table.");
        }
        for (var row : request.units()) {
            if (!unique.add(row.id())) throw conflict("A portion was selected twice.");
            int changed = jdbc.update("""
                    UPDATE pos_order_units SET table_id = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP
                    WHERE catalog_id = ? AND id = ? AND table_id = ? AND version = ? AND payment_status = 'UNPAID'
                    """, request.toTableId(), catalogId, row.id().toString(), request.fromTableId(), row.version());
            if (changed != 1) throw conflict("This portion has changed, moved, or been paid. Refresh the order.");
            jdbc.update("INSERT INTO pos_order_unit_transfers (catalog_id, unit_id, from_table_id, to_table_id) VALUES (?, ?, ?, ?)",
                    catalogId, row.id().toString(), request.fromTableId(), request.toTableId());
        }
        return list(catalogId);
    }

    private void lockCatalog(Long catalogId) {
        var ids = jdbc.queryForList("SELECT id FROM pos_catalogs WHERE id = ? FOR UPDATE", Long.class, catalogId);
        if (ids.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog not found.");
    }
    private void activeTable(Long catalogId, Long tableId) {
        if (!"ACTIVE".equals(tables.find(catalogId, tableId).status())) throw conflict("Select an active table.");
    }
    private ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT, message); }

    private List<Order> load(Long catalogId, String orderId) {
        String clause = orderId == null ? " AND payment_status = 'UNPAID'" : " AND order_id = ?";
        Object[] args = orderId == null ? new Object[] {catalogId} : new Object[] {catalogId, orderId};
        var options = new HashMap<String, List<OptionSnapshot>>();
        jdbc.query("""
                SELECT o.* FROM pos_order_unit_options o JOIN pos_order_units u ON o.unit_id = u.id AND o.catalog_id = u.catalog_id
                WHERE u.catalog_id = ?
                """ + (orderId == null ? " AND u.payment_status = 'UNPAID'" : " AND u.order_id = ?") + " ORDER BY o.id",
                (org.springframework.jdbc.core.RowCallbackHandler) rs -> options.computeIfAbsent(rs.getString("unit_id"), ignored -> new ArrayList<>()).add(
                        new OptionSnapshot(rs.getLong("class_id"), rs.getLong("option_id"), rs.getObject("option_item_id", Long.class),
                                rs.getString("class_name"), rs.getString("option_name"), rs.getString("pricing_mode"), rs.getBigDecimal("price"))), args);
        var byOrder = new HashMap<String, List<Unit>>();
        jdbc.query("SELECT * FROM pos_order_units WHERE catalog_id = ?" + clause + " ORDER BY unit_number",
                (org.springframework.jdbc.core.RowCallbackHandler) rs -> byOrder.computeIfAbsent(rs.getString("order_id"), ignored -> new ArrayList<>()).add(unit(rs, options)), args);
        var headers = jdbc.query("SELECT * FROM pos_orders WHERE catalog_id = ?" + (orderId == null ? "" : " AND id = ?") + " ORDER BY order_number",
                (rs, index) -> new Order(rs.getString("id"), rs.getString("order_code"), catalogId, rs.getLong("original_table_id"), rs.getString("kitchen_note"),
                        rs.getTimestamp("created_at").toLocalDateTime(), List.copyOf(byOrder.getOrDefault(rs.getString("id"), List.of()))), args);
        return orderId == null ? headers.stream().filter(order -> !order.units().isEmpty()).toList() : headers;
    }
    private Unit unit(ResultSet rs, Map<String, List<OptionSnapshot>> options) throws SQLException {
        String id = rs.getString("id");
        return new Unit(id, rs.getLong("unit_number"), rs.getString("order_id"), rs.getLong("item_id"), rs.getString("item_code"), rs.getString("item_name"),
                rs.getBigDecimal("unit_price"), rs.getLong("table_id"), rs.getString("payment_status"), rs.getString("kitchen_status"),
                rs.getInt("version"), List.copyOf(options.getOrDefault(id, List.of())));
    }
}
