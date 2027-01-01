package com.aiosnova.possystem.item;

import java.sql.ResultSet;
import java.math.BigDecimal;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

@Profile("database")
@Repository
public class ItemRepository {

    private final JdbcTemplate jdbc;

    public ItemRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Long findCentralCatalog() {
        return jdbc.queryForObject("SELECT id FROM pos_catalogs WHERE central_marker = 1", Long.class);
    }

    public String findOwnerName(Long catalogId) {
        return jdbc.queryForObject("""
                SELECT COALESCE(company.name, company_group.name)
                FROM pos_catalogs catalog
                LEFT JOIN companies company ON company.id = catalog.company_id
                LEFT JOIN company_groups company_group ON company_group.id = catalog.group_id
                WHERE catalog.id = ?
                """, String.class, catalogId);
    }

    public String findImageKey(Long itemId) {
        return jdbc.queryForObject("SELECT image_key FROM items WHERE id = ?", String.class, itemId);
    }

    public void setImageKey(Long itemId, String key) {
        jdbc.update("UPDATE items SET image_key = ? WHERE id = ?", key, itemId);
    }

    public boolean codeExists(Long catalogId, String code) {
        // Soft-deleted items still reserve their codes.
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM items WHERE (catalog_id = ? OR
                    EXISTS (SELECT 1 FROM pos_catalogs WHERE id = ? AND central_marker = 1)) AND code = ?)
                """, Boolean.class, catalogId, code));
    }

    public boolean codeExistsExcludingItem(Long catalogId, String code, Long excludedItemId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM items
                WHERE catalog_id = ? AND code = ? AND id <> ?)
                """, Boolean.class, catalogId, code, excludedItemId));
    }

    public BigDecimal highestNumericCode(Long catalogId, String prefix) {
        // Match prefixes literally (including '%' and '_'), using the code
        // column's collation. Deleted item codes still count toward the maximum.
        return jdbc.queryForObject("""
                SELECT COALESCE(MAX(CAST(SUBSTRING(code, CHAR_LENGTH(?) + 1) AS DECIMAL(50, 0))), 0)
                FROM items
                WHERE (catalog_id = ? OR EXISTS (SELECT 1 FROM pos_catalogs WHERE id = ? AND central_marker = 1))
                  AND LEFT(code, CHAR_LENGTH(?)) = ?
                  AND SUBSTRING(code, CHAR_LENGTH(?) + 1) REGEXP '^[0-9]+$'
                """, BigDecimal.class, prefix, catalogId, catalogId, prefix, prefix, prefix);
    }

    public record ItemListRow(Item item, boolean hasImage) {}

    public List<ItemListRow> findAllByCatalogId(Long catalogId) {
        return jdbc.query("""
                SELECT i.*, COALESCE(listing.sale_status, i.status) AS effective_status
                FROM item_catalogs listing JOIN items i ON i.id = listing.item_id
                WHERE listing.catalog_id = ? AND listing.enabled AND i.deleted_at IS NULL
                ORDER BY i.code, i.id
                """,
                (rs, rowNum) -> new ItemListRow(mapItem(rs, rowNum), rs.getString("image_key") != null),
                catalogId);
    }

    public Optional<Item> findById(Long catalogId, Long id) {
        List<Item> rows = jdbc.query("""
                SELECT i.*, COALESCE(listing.sale_status, i.status) AS effective_status
                FROM item_catalogs listing JOIN items i ON i.id = listing.item_id
                WHERE listing.catalog_id = ? AND listing.enabled AND i.id = ? AND i.deleted_at IS NULL
                """,
                this::mapItem,
                catalogId,
                id);

        return rows.stream().findFirst();
    }

    public Optional<Item> findMaster(Long id) {
        return jdbc.query("""
                SELECT i.*, i.status AS effective_status
                FROM items i
                WHERE i.id = ? AND i.deleted_at IS NULL
                """, this::mapItem, id).stream().findFirst();
    }

    public record Listing(Long catalogId, boolean enabled, long revision) {}

    public List<Listing> findListings(Long id) {
        return jdbc.query("""
                SELECT catalog_id, enabled, revision FROM item_catalogs WHERE item_id = ? ORDER BY catalog_id
                """, (rs, row) -> new Listing(rs.getLong("catalog_id"),
                rs.getBoolean("enabled"), rs.getLong("revision")), id);
    }

    public boolean menuManaged(Long catalog, Long item) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM item_catalogs
                    WHERE catalog_id = ? AND item_id = ? AND menu_managed)
                """, Boolean.class, catalog, item));
    }

    public void saveListing(Long catalogId, Long itemId, boolean enabled) {
        jdbc.update("""
                INSERT INTO item_catalogs (catalog_id, item_id, enabled)
                VALUES (?, ?, ?) AS incoming
                ON DUPLICATE KEY UPDATE enabled = incoming.enabled, revision = item_catalogs.revision + 1
                """, catalogId, itemId, enabled);
    }

    public void updateMasterStatus(Long catalogId, Long itemId, String status) {
        jdbc.update("UPDATE items SET status = ? WHERE catalog_id = ? AND id = ?", status, catalogId, itemId);
    }

    public void setListingStatus(Long catalogId, Long itemId, String status) {
        jdbc.update("""
                UPDATE item_catalogs SET sale_status = ?, revision = revision + 1
                WHERE catalog_id = ? AND item_id = ? AND enabled
                """, status, catalogId, itemId);
    }

    public boolean hasActiveListing(Long itemId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM item_catalogs listing JOIN items item ON item.id = listing.item_id
                    WHERE listing.item_id = ? AND listing.enabled AND COALESCE(listing.sale_status, item.status) = 'ACTIVE'
                )
                """, Boolean.class, itemId));
    }

    public boolean isCompanyCatalog(Long catalogId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM pos_catalogs WHERE id = ? AND company_id IS NOT NULL)
                """, Boolean.class, catalogId));
    }

    public boolean hasListingConflict(Long catalogId, Long id, String code, String name, String barcode) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM items i LEFT JOIN item_catalogs listing
                        ON listing.item_id = i.id AND listing.catalog_id = ?
                    WHERE i.id <> ? AND i.deleted_at IS NULL
                        AND (listing.enabled OR i.catalog_id = ?)
                        AND (i.code = ? OR i.name = ? OR i.barcode = ?)
                )
                """, Boolean.class, catalogId, id, catalogId, code, name, barcode));
    }

    public boolean hasMissingSharedOptions(Long itemId, Long targetCatalogId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM item_class_assignments assignment
                    JOIN item_class_options opt ON opt.class_id = assignment.class_id AND opt.status = 'ACTIVE'
                    JOIN items child ON child.id = opt.item_id
                    LEFT JOIN item_catalogs listing ON listing.item_id = child.id AND listing.catalog_id = ?
                    WHERE assignment.item_id = ? AND
                        (COALESCE(listing.enabled, FALSE) = FALSE OR COALESCE(listing.sale_status, child.status) <> 'ACTIVE' OR child.deleted_at IS NOT NULL)
                )
                """, Boolean.class, targetCatalogId, itemId));
    }

    // Count only sellable options in the target catalog. A disabled optional option
    // does not prevent sale, and required groups can use any remaining option.
    private static final String AVAILABLE_OPTIONS = """
            SELECT COUNT(*)
            FROM item_class_options option_row
            LEFT JOIN items child ON child.id = option_row.item_id
            LEFT JOIN item_catalogs child_listing ON child_listing.item_id = child.id AND child_listing.catalog_id = ?
            WHERE option_row.class_id = assignment.class_id AND option_row.status = 'ACTIVE'
                AND class_row.status = 'ACTIVE' AND class_row.deleted_at IS NULL
                AND (option_row.item_id IS NULL OR (
                    child_listing.enabled AND COALESCE(child_listing.sale_status, child.status) = 'ACTIVE'
                    AND child.deleted_at IS NULL AND child.product_mode = 'ITEM'
                    AND (? IS NULL OR child.id <> ?)
                ))
            """;

    public boolean hasUnavailableRequiredOptions(Long itemId, Long catalogId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM item_class_assignments assignment
                    JOIN item_classes class_row ON class_row.id = assignment.class_id
                    WHERE assignment.item_id = ? AND assignment.min_selection > 0
                      AND assignment.min_selection > (
                """ + AVAILABLE_OPTIONS + "))", Boolean.class, itemId, catalogId, null, null));
    }

    public boolean isRequiredForLocalSale(Long itemId, Long catalogId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM item_class_assignments assignment
                    JOIN item_classes class_row ON class_row.id = assignment.class_id
                    JOIN items parent ON parent.id = assignment.item_id AND parent.deleted_at IS NULL
                    JOIN item_catalogs listing ON listing.item_id = parent.id AND listing.catalog_id = ?
                    WHERE listing.enabled AND COALESCE(listing.sale_status, parent.status) = 'ACTIVE'
                      AND assignment.min_selection > 0
                      AND EXISTS (
                          SELECT 1 FROM item_class_options option_row WHERE option_row.class_id = assignment.class_id
                              AND option_row.item_id = ? AND option_row.status = 'ACTIVE'
                      )
                      AND assignment.min_selection > (
                """ + AVAILABLE_OPTIONS + "))", Boolean.class, catalogId, itemId, catalogId, itemId, itemId));
    }

    public boolean isNeededByListedItem(Long itemId, Long catalogId, boolean sharedOnly) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM item_class_options opt
                    JOIN item_class_assignments assignment ON assignment.class_id = opt.class_id
                    JOIN items parent ON parent.id = assignment.item_id
                    JOIN item_catalogs listing ON listing.item_id = parent.id AND listing.catalog_id = ?
                    WHERE opt.item_id = ? AND opt.status = 'ACTIVE' AND listing.enabled
                        AND (NOT ? OR parent.catalog_id <> listing.catalog_id) AND COALESCE(listing.sale_status, parent.status) = 'ACTIVE'
                        AND parent.deleted_at IS NULL
                )
                """, Boolean.class, catalogId, itemId, sharedOnly));
    }

    public boolean nameExists(Long catalogId, String name, Long excludedItemId) {
        // Inactive items still reserve their names; soft-deleted items do not.
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM items
                    WHERE catalog_id = ? AND name = ?
                      AND deleted_at IS NULL
                      AND (? IS NULL OR id <> ?)
                )
                """, Boolean.class, catalogId, name, excludedItemId, excludedItemId));
    }

    public Long create(Item item) {
        String sql = """
                INSERT INTO items (
                    catalog_id,
                    category_id,
                    code,
                    name,
                    description,
                    long_description,
                    short_description,
                    kitchen_description,
                    barcode,
                    uom_code,
                    item_quantity,
                    kitchen_queue,
                    weighing_item,
                    lot_tracking,
                    open_item,
                    allow_name_override,
                    status,
                    product_mode
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """;

        KeyHolder keyHolder = new GeneratedKeyHolder();

        jdbc.update(connection -> {
            var statement = connection.prepareStatement(
                    sql,
                    Statement.RETURN_GENERATED_KEYS);

            statement.setLong(1, item.catalogId());
            statement.setObject(2, item.categoryId());
            statement.setString(3, item.code());
            statement.setString(4, item.name());
            statement.setString(5, item.description());
            statement.setString(6, item.longDescription());
            statement.setString(7, item.shortDescription());
            statement.setString(8, item.kitchenDescription());
            statement.setString(9, item.barcode());
            statement.setString(10, item.uomCode());
            statement.setBigDecimal(11, item.itemQuantity());
            statement.setString(12, item.kitchenQueue());
            statement.setBoolean(13, item.weighingItem());
            statement.setBoolean(14, item.lotTracking());
            statement.setBoolean(15, item.openItem());
            statement.setBoolean(16, item.allowNameOverride());
            statement.setString(17, item.status());
            statement.setString(18, item.productMode().name());

            return statement;
        }, keyHolder);

        Number generatedId = keyHolder.getKey();

        if (generatedId == null) {
            throw new IllegalStateException(
                    "Item was inserted but no ID was returned.");
        }

        return generatedId.longValue();
    }

    public int update(Item item) {
        return jdbc.update("""
                UPDATE items
                SET category_id = ?,
                    code = ?,
                    name = ?,
                    description = ?,
                    long_description = ?,
                    short_description = ?,
                    kitchen_description = ?,
                    barcode = ?,
                    uom_code = ?,
                    item_quantity = ?,
                    kitchen_queue = ?,
                    weighing_item = ?,
                    lot_tracking = ?,
                    open_item = ?,
                    allow_name_override = ?,
                    status = ?,
                    product_mode = ?
                WHERE catalog_id = ?
                    AND id = ?
                    AND deleted_at IS NULL
                """,
                item.categoryId(),
                item.code(),
                item.name(),
                item.description(),
                item.longDescription(),
                item.shortDescription(),
                item.kitchenDescription(),
                item.barcode(),
                item.uomCode(),
                item.itemQuantity(),
                item.kitchenQueue(),
                item.weighingItem(),
                item.lotTracking(),
                item.openItem(),
                item.allowNameOverride(),
                item.status(),
                item.productMode().name(),
                item.catalogId(),
                item.id());
    }

    public boolean lockActiveCatalog(Long catalogId) {
        return !jdbc.queryForList("""
                SELECT catalog.id
                FROM pos_catalogs AS catalog
                LEFT JOIN companies AS company
                    ON company.id = catalog.company_id
                LEFT JOIN company_groups AS company_group
                    ON company_group.id = catalog.group_id
                WHERE catalog.id = ?
                  AND (
                      company.status = 'ACTIVE'
                      OR company_group.status = 'ACTIVE'
                      OR catalog.central_marker = 1
                  )
                FOR UPDATE
                """,
                Long.class,
                catalogId).isEmpty();
    }

    public int softDelete(Long catalogId, Long id) {
        return jdbc.update("""
                UPDATE items
                SET deleted_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                WHERE catalog_id = ?
                  AND id = ?
                  AND status = 'INACTIVE'
                  AND deleted_at IS NULL
                """,
                catalogId,
                id);
    }

    private Item mapItem(ResultSet rs, int rowNum)
            throws SQLException {

        return new Item(
                rs.getLong("id"),
                rs.getLong("catalog_id"),
                rs.getObject("category_id", Long.class),
                rs.getString("code"),
                rs.getString("name"),
                rs.getString("description"),
                rs.getString("long_description"),
                rs.getString("short_description"),
                rs.getString("kitchen_description"),
                rs.getString("barcode"),
                rs.getString("uom_code"),
                rs.getBigDecimal("item_quantity"),
                rs.getString("kitchen_queue"),
                rs.getBoolean("weighing_item"),
                rs.getBoolean("lot_tracking"),
                rs.getBoolean("open_item"),
                rs.getBoolean("allow_name_override"),
                ProductMode.valueOf(rs.getString("product_mode")),
                rs.getString("effective_status"),
                rs.getObject("created_at", LocalDateTime.class),
                rs.getObject("updated_at", LocalDateTime.class));
    }
}
