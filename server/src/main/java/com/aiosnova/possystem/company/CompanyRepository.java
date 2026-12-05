package com.aiosnova.possystem.company;

import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.context.annotation.Profile;

@Profile("database")
@Repository
public class CompanyRepository {

    private final JdbcTemplate jdbc;

    public CompanyRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public boolean existsActive(Long companyId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM companies WHERE id = ? AND status = 'ACTIVE')
                """, Boolean.class, companyId));
    }

    public List<Company> findActiveCompanies() {
        return jdbc.query("""
                SELECT id, group_id, code, name
                FROM companies
                WHERE status = 'ACTIVE'
                ORDER BY name, id
                """,
                (rs, rowNum) -> new Company(
                        rs.getLong("id"),
                        rs.getObject("group_id", Long.class),
                        rs.getString("code"),
                        rs.getString("name")
                ));
    }

    public List<CompanyGroup> findActiveGroups() {
        return jdbc.query("""
                SELECT id, code, name
                FROM company_groups
                WHERE status = 'ACTIVE'
                ORDER BY name, id
                """,
                (rs, rowNum) -> new CompanyGroup(
                        rs.getLong("id"),
                        rs.getString("code"),
                        rs.getString("name")
                ));
    }

    public record Company(
            Long id,
            Long groupId,
            String code,
            String name
    ) {
    }

    public record CompanyGroup(
            Long id,
            String code,
            String name
    ) {
    }
}
