package com.aiosnova.possystem.catalog;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Optional;

import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Profile("database")
@Repository
public class PosCatalogRepository {

    private final JdbcTemplate jdbc;

    public PosCatalogRepository(JdbcTemplate jdbc){
        this.jdbc = jdbc;
    }

    public Optional<PosCatalog> findActiveByCompanyId(Long companyId){
        return jdbc.query("""
                SELECT catalog.id, catalog.company_id, catalog.group_id
                FROM pos_catalogs AS catalog
                JOIN companies AS company
                    ON company.id = catalog.company_id
                WHERE catalog.company_id = ?
                    AND company.status = 'ACTIVE'
                """,
                this::mapCatalog,
                companyId)
                .stream()
                .findFirst();
    }

    public Optional<PosCatalog> findActiveByGroupId(Long groupId){
        return jdbc.query("""
                SELECT catalog.id, catalog.company_id, catalog.group_id
                FROM pos_catalogs AS catalog
                JOIN company_groups AS company_group
                    ON company_group.id = catalog.group_id
                WHERE catalog.group_id = ?
                    AND company_group.status = 'ACTIVE'
                """,
                this::mapCatalog,
                groupId)
                .stream()
                .findFirst();
    }

    public Optional<PosCatalog> findActiveById(Long catalogId) {
        return jdbc.query("""
                SELECT catalog.id, catalog.company_id, catalog.group_id
                FROM pos_catalogs AS catalog
                LEFT JOIN companies AS company ON company.id = catalog.company_id
                LEFT JOIN company_groups AS company_group ON company_group.id = catalog.group_id
                WHERE catalog.id = ?
                    AND (company.status = 'ACTIVE' OR company_group.status = 'ACTIVE')
                """, this::mapCatalog, catalogId).stream().findFirst();
    }

    private PosCatalog mapCatalog(ResultSet rs, int rowNum)
            throws SQLException {
        return new PosCatalog(
            rs.getLong("id"),
            rs.getObject("company_id", Long.class),
            rs.getObject("group_id", Long.class)
        );
    }
}
