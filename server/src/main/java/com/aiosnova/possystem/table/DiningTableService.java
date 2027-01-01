package com.aiosnova.possystem.table;

import java.util.List;
import jakarta.validation.constraints.*;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.annotation.Transactional;
import java.sql.Statement;

@Service
@Profile("database")
public class DiningTableService {
    static class TableConflict extends ResponseStatusException {
        TableConflict(String code) { super(HttpStatus.CONFLICT, code); }
    }
    public record DiningTable(Long id, String name, int seats, String status, TableShape shape) {}
    private final JdbcTemplate jdbc;
    private com.aiosnova.possystem.order.OrderSocket layoutSocket;
    @org.springframework.beans.factory.annotation.Autowired
    public void setLayoutSocket(com.aiosnova.possystem.order.OrderSocket socket) { this.layoutSocket = socket; }
    public DiningTableService(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    public record Position(@NotNull @Positive Long id, @NotNull @DecimalMin("0") @DecimalMax("1") Double x,
                           @NotNull @DecimalMin("0") @DecimalMax("10000") Double y) {}

    public List<Position> positions(Long catalogId) {
        return jdbc.query("SELECT id, layout_x, layout_y FROM dining_tables WHERE catalog_id = ? AND layout_x IS NOT NULL AND layout_y IS NOT NULL ORDER BY id",
                (rs, row) -> new Position(rs.getLong("id"), rs.getDouble("layout_x"), rs.getDouble("layout_y")), catalogId);
    }
    @Transactional
    public List<Position> savePositions(Long catalogId, List<Position> positions) {
        jdbc.queryForList("SELECT id FROM pos_catalogs WHERE id = ? FOR UPDATE", Long.class, catalogId);
        var ids = new java.util.HashSet<Long>();
        for (var position : positions) {
            if (position == null || position.id() == null || position.x() == null || position.y() == null ||
                    !Double.isFinite(position.x()) || !Double.isFinite(position.y()) || position.x() < 0 || position.x() > 1 || position.y() < 0 || position.y() > 10000 || !ids.add(position.id()))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid table positions.");
            find(catalogId, position.id());
        }
        jdbc.update("UPDATE dining_tables SET layout_x = NULL, layout_y = NULL WHERE catalog_id = ?", catalogId);
        for (var position : positions) jdbc.update("UPDATE dining_tables SET layout_x = ?, layout_y = ? WHERE catalog_id = ? AND id = ?", position.x(), position.y(), catalogId, position.id());
        if (layoutSocket != null && org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override public void afterCommit() { layoutSocket.layoutChanged(catalogId); }
                });
        }
        return positions(catalogId);
    }

    public List<DiningTable> list(Long catalogId) {
        return jdbc.query("SELECT id, name, seats, status, shape FROM dining_tables WHERE catalog_id = ? ORDER BY id",
                (rs, row) -> new DiningTable(rs.getLong("id"), rs.getString("name"), rs.getInt("seats"), rs.getString("status"), TableShape.valueOf(rs.getString("shape"))), catalogId);
    }
    public DiningTable find(Long catalogId, Long id) {
        return jdbc.query("SELECT id, name, seats, status, shape FROM dining_tables WHERE catalog_id = ? AND id = ?",
                (rs, row) -> new DiningTable(rs.getLong("id"), rs.getString("name"), rs.getInt("seats"), rs.getString("status"), TableShape.valueOf(rs.getString("shape"))), catalogId, id)
                .stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Table not found."));
    }
    @Transactional
    public DiningTable save(Long catalogId, Long id, DiningTableController.TableRequest request) {
        String name = request.name().trim();
        if (name.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a table name.");
        try {
            if (id == null) {
                var key = new GeneratedKeyHolder();
                jdbc.update(connection -> {
                    var statement = connection.prepareStatement("INSERT INTO dining_tables (catalog_id, name, seats, status, shape) VALUES (?, ?, ?, ?, ?)", Statement.RETURN_GENERATED_KEYS);
                    statement.setLong(1, catalogId);
                    statement.setString(2, name);
                    statement.setInt(3, request.seats());
                    statement.setString(4, request.status());
                    statement.setString(5, request.shape().name());
                    return statement;
                }, key);
                id = key.getKey().longValue();
            } else {
                var current = find(catalogId, id);
                if ("INACTIVE".equals(current.status())
                        && (!current.name().equals(name) || current.seats() != request.seats() || current.shape() != request.shape())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Activate the table before editing its details.");
                }
                if ("INACTIVE".equals(request.status())) {
                    // Use a locking read after acquiring the catalog lock to see newly committed orders.
                    jdbc.queryForList("SELECT id FROM pos_catalogs WHERE id = ? FOR UPDATE", Long.class, catalogId);
                    if (!jdbc.queryForList("""
                            SELECT 1 FROM pos_order_units
                            WHERE catalog_id = ? AND table_id = ? AND payment_status = 'UNPAID' LIMIT 1 FOR UPDATE
                            """, Integer.class, catalogId, id).isEmpty()) {
                        throw new TableConflict("TABLE_HAS_UNPAID_ORDERS");
                    }
                }
                jdbc.update("UPDATE dining_tables SET name = ?, seats = ?, status = ?, shape = ? WHERE catalog_id = ? AND id = ?",
                        name, request.seats(), request.status(), request.shape().name(), catalogId, id);
            }
        } catch (DuplicateKeyException exception) {
            throw new TableConflict("TABLE_NAME_IN_USE");
        }
        notifyTables(catalogId);
        return find(catalogId, id);
    }
    @Transactional
    public void delete(Long catalogId, Long id) {
        try {
            if (jdbc.update("DELETE FROM dining_tables WHERE catalog_id = ? AND id = ? AND status = 'INACTIVE'", catalogId, id) == 0) {
                find(catalogId, id);
                throw new TableConflict("TABLE_DELETE_REQUIRES_INACTIVE");
            }
        } catch (DataIntegrityViolationException exception) {
            throw new TableConflict("TABLE_HAS_TRANSACTION_HISTORY");
        }
        notifyTables(catalogId);
    }
    private void notifyTables(Long catalogId) {
        if (layoutSocket != null && org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override public void afterCommit() { layoutSocket.tablesChanged(catalogId); }
                });
        }
    }
}
