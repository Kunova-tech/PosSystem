package com.aiosnova.possystem.item;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.List;
import java.sql.Statement;


import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

@Profile ("database")
@Repository 
public class ItemPriceRepository {
    
    private final JdbcTemplate jdbc;

    public ItemPriceRepository(JdbcTemplate jdbc){
        this.jdbc = jdbc;
    }

    public List<ItemPrice> findAllByCatalogId(Long catalogId) {
        return jdbc.query("""
                SELECT p.* FROM item_prices p
                JOIN items i ON i.catalog_id = p.catalog_id AND i.id = p.item_id
                WHERE p.catalog_id = ? AND i.deleted_at IS NULL
                ORDER BY p.item_id, p.is_default DESC, p.price_name, p.id
                """, this::mapItemPrice, catalogId);
    }

    public List<ItemPrice> findAllByItemId(
        Long catalogId,
        Long itemId
    ){
        return jdbc.query("""
            SELECT *
            FROM item_prices
            WHERE catalog_id = ? AND item_id = ?
            ORDER BY is_default DESC, price_name, id
            """,
            this::mapItemPrice,
            catalogId,
            itemId);
    }

    public Long create(ItemPrice price){
        String sql = """
                INSERT INTO item_prices (
                    catalog_id,
                    item_id,
                    price_name,
                    selling_price,
                    is_default
                )
                VALUES (?, ?, ?, ?, ?)
                """;

        KeyHolder keyHolder = new GeneratedKeyHolder();

        jdbc.update(connection -> {
            var statement = connection.prepareStatement(
                sql,
                Statement.RETURN_GENERATED_KEYS
            );

            statement.setLong(1, price.catalogId());
            statement.setLong(2, price.itemId());
            statement.setString(3, price.priceName());
            statement.setBigDecimal(4, price.sellingPrice());
            statement.setBoolean(5, price.isDefault());

            return statement;
        }, keyHolder);

        Number generatedId = keyHolder.getKey();

        if(generatedId == null){
            throw new IllegalStateException(
                "Item price was inserted but no ID was returned."
            );
        }

        return generatedId.longValue();
    }

    public int update(ItemPrice price) {
        return jdbc.update("""
                UPDATE item_prices
                SET price_name = ?,
                    selling_price = ?,
                    is_default = ?
                WHERE catalog_id = ?
                    AND item_id = ?
                    AND id = ?
                """,
                price.priceName(),
                price.sellingPrice(),
                price.isDefault(),
                price.catalogId(),
                price.itemId(),
                price.id());
    }

    public int clearDefaults(Long catalogId, Long itemId) {
        return jdbc.update("""
                UPDATE item_prices
                SET is_default = FALSE
                WHERE catalog_id = ?
                    AND item_id = ?
                    AND is_default = TRUE
                """,
                catalogId,
                itemId);
    }

    public int deleteById(
            Long catalogId,
            Long itemId,
            Long id) {
        return jdbc.update("""
                DELETE FROM item_prices
                WHERE catalog_id = ?
                    AND item_id = ?
                    AND id = ?
                """,
                catalogId,
                itemId,
                id);
    }

    private ItemPrice mapItemPrice(ResultSet rs, int rowNum)
            throws SQLException{

        return new ItemPrice(
            rs.getLong("id"),
            rs.getLong("catalog_id"),
            rs.getLong("item_id"),
            rs.getString("price_name"),
            rs.getBigDecimal("selling_price"),
            rs.getBoolean("is_default"),
            rs.getObject("created_at", LocalDateTime.class),
            rs.getObject("updated_at", LocalDateTime.class)
        );


    }
}
