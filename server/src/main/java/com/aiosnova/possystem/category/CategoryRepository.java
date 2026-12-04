package com.aiosnova.possystem.category;

import org.springframework.context.annotation.Profile;

import java.sql.ResultSet;
import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.sql.Statement;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

@Profile("database")
@Repository
public class CategoryRepository {
    private final JdbcTemplate jdbc;

    public CategoryRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public boolean codeExists(Long companyId, String code) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM categories WHERE company_id = ? AND code = ?)
                """, Boolean.class, companyId, code));
    }

    public BigDecimal highestNumericCode(Long companyId) {
        return jdbc.queryForObject("""
                SELECT COALESCE(MAX(CAST(code AS DECIMAL(50, 0))), 0)
                FROM categories
                WHERE company_id = ? AND code REGEXP '^[0-9]+$'
                """, BigDecimal.class, companyId);
    }

    public List<Category> findAllByCompanyId(Long companyId) {
        return jdbc.query("""
                SELECT *
                FROM categories
                WHERE company_id = ?
                ORDER BY display_order, id
                """,
                this::mapCategory,
                companyId);
    }

    public Optional<Category> findById(Long companyId, Long id) {
        List<Category> rows = jdbc.query("""
                SELECT *
                FROM categories
                WHERE company_id = ? AND id = ?
                """,
                this::mapCategory,
                companyId,
                id);

        return rows.stream().findFirst();
    }

    public Long create(Category category) {
        String sql = """
                    INSERT INTO categories(
                    company_id, parent_id, code, name,
                    description, item_prefix, display_order, status
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """;

        KeyHolder keyHolder = new GeneratedKeyHolder();

        jdbc.update(connection -> {
            var statement = connection.prepareStatement(
                    sql,
                    Statement.RETURN_GENERATED_KEYS);

            statement.setLong(1, category.companyId());
            statement.setObject(2, category.parentId());
            statement.setString(3, category.code());
            statement.setString(4, category.name());
            statement.setString(5, category.description());
            statement.setString(6, category.itemPrefix());
            statement.setInt(7, category.displayOrder());
            statement.setString(8, category.status());

            return statement;
        }, keyHolder);

        Number generatedId = keyHolder.getKey();

        if (generatedId == null) {
            throw new IllegalStateException(
                    "Category was inserted but no ID was returned.");
        }

        return generatedId.longValue();
    }

    public int update(Category category) {
        return jdbc.update("""
                    UPDATE categories
                    SET parent_id = ?,
                        code = ?,
                        name = ?,
                        description = ?,
                        item_prefix = ?,
                        display_order = ?,
                        status = ?
                    WHERE company_id = ? AND id = ?
                """,
                category.parentId(),
                category.code(),
                category.name(),
                category.description(),
                category.itemPrefix(),
                category.displayOrder(),
                category.status(),
                category.companyId(),
                category.id());
    }

    public int delete(Long companyId, Long id) {
        return jdbc.update("""
                    DELETE FROM categories
                    WHERE company_id = ? AND id = ?
                """, companyId, id);
    }

    public int nextDisplayOrder(Long companyId, Long parentId) {
        return jdbc.queryForObject("""
                SELECT COALESCE(MAX(display_order), -1) + 1
                FROM categories
                WHERE company_id = ? AND parent_id <=> ?
                """,
                Integer.class,
                companyId,
                parentId);
    }

    public boolean lockCompany(Long companyId) {
        return !jdbc.queryForList("""
                SELECT id
                FROM companies
                WHERE id = ? AND status = 'ACTIVE'
                FOR UPDATE
                """,
                Long.class,
                companyId).isEmpty();
    }

    public boolean hasChildren(Long companyId, Long categoryId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1
                    FROM categories
                    WHERE company_id = ? AND parent_id = ?
                )
                """,
                Boolean.class,
                companyId,
                categoryId));
    }

    public List<Long> findSiblingIds(Long companyId, Long parentId) {
        return jdbc.queryForList("""
                        SELECT id
                        FROM categories
                        WHERE company_id = ? AND parent_id <=> ?
                        ORDER BY display_order, id
                """, Long.class, companyId, parentId);
    }

    public int updateDisplayOrder(
            Long companyId,
            Long parentId,
            Long id,
            int displayOrder) {
        return jdbc.update("""
                UPDATE categories
                SET display_order = ?
                WHERE company_id = ?
                    AND parent_id <=> ?
                    AND id = ?
                """,
                displayOrder,
                companyId,
                parentId,
                id);
    }

    private Category mapCategory(ResultSet rs, int rowNum)
            throws SQLException {

        return new Category(
                rs.getLong("id"),
                rs.getLong("company_id"),
                rs.getObject("parent_id", Long.class),
                rs.getString("code"),
                rs.getString("name"),
                rs.getString("description"),
                rs.getString("item_prefix"),
                rs.getInt("display_order"),
                rs.getString("status"),
                rs.getObject("created_at", LocalDateTime.class),
                rs.getObject("updated_at", LocalDateTime.class));
    }
}
