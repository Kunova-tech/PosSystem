package com.aiosnova.possystem.account;

import com.aiosnova.possystem.catalog.PosCatalogService;
import java.sql.Statement;
import java.util.List;
import java.util.Locale;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("database")
public class PosAccountService {
    public record Account(Long id, String username, String name, String status, String note, String membershipStatus) {}
    public record Draft(String username, String name, String status, String note, String password, List<GrantChange> grantChanges) {
        public Draft(String username, String name, String status, String note, String password) { this(username, name, status, note, password, null); }
    }
    public record Grant(Long catalogId, String status) {}
    public record GrantChange(Long catalogId, boolean granted, String status) {}
    public record Owner(Long catalogId, String ownerType, Long ownerId, String name) {}
    public record Access(Long accountId, String name, Long catalogId, Long companyId, Long groupId, List<Owner> companies) {}
    private final JdbcTemplate jdbc;
    private final PosCatalogService catalogs;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder(12);
    private final String dummyHash = passwords.encode("invalid-account-password");
    public PosAccountService(JdbcTemplate jdbc, PosCatalogService catalogs) { this.jdbc = jdbc; this.catalogs = catalogs; }

    public List<Account> list(Long catalogId) {
        catalogs.findById(catalogId);
        return jdbc.query("SELECT a.id, a.username, a.display_name, a.status, a.note, m.status AS membership_status FROM pos_accounts a JOIN pos_account_catalogs m ON m.account_id = a.id WHERE m.catalog_id = ? ORDER BY a.id",
            (rs, row) -> new Account(rs.getLong("id"), rs.getString("username"), rs.getString("display_name"), rs.getString("status"), rs.getString("note"), rs.getString("membership_status")), catalogId);
    }
    public Account find(Long catalogId, Long id) {
        return list(catalogId).stream().filter(account -> account.id().equals(id)).findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found."));
    }
    private String username(String value) { return value == null ? "" : value.trim().toLowerCase(Locale.ROOT); }
    private boolean validStatus(String value) { return "ACTIVE".equals(value) || "INACTIVE".equals(value); }

    @Transactional
    public Account save(Long catalogId, Long id, Draft draft) {
        catalogs.findById(catalogId);
        boolean creating = id == null;
        if (!creating) find(catalogId, id);
        String user = username(draft.username()), name = draft.name() == null ? "" : draft.name().trim();
        String note = draft.note() == null ? "" : draft.note().trim();
        String password = draft.password();
        boolean changePassword = password != null && !password.isEmpty();
        if (user.isEmpty() || user.length() > 80 || name.isEmpty() || name.length() > 80 || note.length() > 500 || !validStatus(draft.status()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a username, display name and valid status.");
        if ((creating && !changePassword) || (changePassword && (password.length() < 8 || password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must contain at least 8 characters and at most 72 UTF-8 bytes.");
        try {
            if (creating) {
                String hash = passwords.encode(password);
                var key = new GeneratedKeyHolder();
                jdbc.update(connection -> {
                    var statement = connection.prepareStatement("INSERT INTO pos_accounts (created_catalog_id, username, display_name, status, note, password_hash) VALUES (?, ?, ?, ?, ?, ?)", Statement.RETURN_GENERATED_KEYS);
                    statement.setLong(1, catalogId); statement.setString(2, user); statement.setString(3, name);
                    statement.setString(4, draft.status()); statement.setString(5, note); statement.setString(6, hash);
                    return statement;
                }, key);
                id = key.getKey().longValue();
                jdbc.update("INSERT INTO pos_account_catalogs (account_id, catalog_id, status) VALUES (?, ?, 'ACTIVE')", id, catalogId);
            } else {
                jdbc.update("UPDATE pos_accounts SET username = ?, display_name = ?, status = ?, note = ? WHERE id = ?", user, name, draft.status(), note, id);
                if (changePassword) jdbc.update("UPDATE pos_accounts SET password_hash = ? WHERE id = ?", passwords.encode(password), id);
            }
        } catch (DuplicateKeyException failure) { throw new ResponseStatusException(HttpStatus.CONFLICT, "Username already exists."); }
        if (changePassword || "INACTIVE".equals(draft.status())) jdbc.update("DELETE FROM pos_sessions WHERE account_id = ?", id);
        audit(id, catalogId, creating ? "account.created" : changePassword ? "account.password.updated" : "account.updated");
        var saved = find(catalogId, id);
        if (draft.grantChanges() != null) updateGrants(catalogId, id, draft.grantChanges());
        return saved;
    }
    @Transactional
    public void delete(Long catalogId, Long id) {
        find(catalogId, id);
        jdbc.update("DELETE FROM pos_sessions WHERE account_id = ? AND catalog_id = ?", id, catalogId);
        jdbc.update("DELETE FROM pos_account_catalogs WHERE account_id = ? AND catalog_id = ?", id, catalogId);
        audit(id, catalogId, "membership.removed");
    }

    public Access authenticate(String username, String password, Long selectedCatalog) {
        return authenticateInternal(username, password, selectedCatalog, false);
    }
    public Access authenticateRuntime(String username, String password, Long configuredCatalog) {
        if (configuredCatalog == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Configure the POS catalog.");
        return authenticateInternal(username, password, configuredCatalog, true);
    }
    private Access authenticateInternal(String username, String password, Long selectedCatalog, boolean runtime) {
        record Credential(Long id, String name, String hash, String status) {}
        var matches = jdbc.query("SELECT id, display_name, password_hash, status FROM pos_accounts WHERE username = ?", (rs, row) -> new Credential(rs.getLong("id"), rs.getString("display_name"), rs.getString("password_hash"), rs.getString("status")), username(username));
        var account = matches.isEmpty() ? null : matches.getFirst();
        String candidate = password == null ? "" : password;
        if (candidate.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        boolean valid = passwords.matches(candidate, account == null ? dummyHash : account.hash());
        if (account == null || !valid || !"ACTIVE".equals(account.status())) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        if (runtime) {
            if (jdbc.queryForObject("SELECT COUNT(*) FROM pos_account_catalogs WHERE account_id = ? AND catalog_id = ? AND status = 'ACTIVE'", Integer.class, account.id(), selectedCatalog) == 0)
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            var owner = catalogs.findById(selectedCatalog);
            var scope = describeOwner(owner);
            return new Access(account.id(), account.name(), selectedCatalog, owner.companyId(), owner.groupId(), List.of(scope));
        }
        var memberships = jdbc.query("SELECT catalog_id FROM pos_account_catalogs WHERE account_id = ? AND status = 'ACTIVE' ORDER BY catalog_id", (rs, row) -> new Grant(rs.getLong("catalog_id"), "ACTIVE"), account.id());
        var choices = new java.util.ArrayList<Owner>();
        for (var membership : memberships) {
            com.aiosnova.possystem.catalog.PosCatalog owner;
            try { owner = catalogs.findById(membership.catalogId()); } catch (ResponseStatusException failure) { continue; }
            if (owner == null) continue;
            choices.add(describeOwner(owner));
        }
        if (choices.isEmpty()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        Owner selected = selectedCatalog == null ? (choices.size() == 1 ? choices.getFirst() : null) : choices.stream().filter(owner -> owner.catalogId().equals(selectedCatalog)).findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        return new Access(account.id(), account.name(), selected == null ? null : selected.catalogId(), selected != null && "company".equals(selected.ownerType()) ? selected.ownerId() : null, selected != null && "group".equals(selected.ownerType()) ? selected.ownerId() : null, choices);
    }
    public String ownerName(Long catalogId) {
        return describeOwner(catalogs.findById(catalogId)).name();
    }

    private Owner describeOwner(com.aiosnova.possystem.catalog.PosCatalog catalog) {
        boolean company = catalog.companyId() != null;
        Long ownerId = company ? catalog.companyId() : catalog.groupId();
        var names = jdbc.queryForList("SELECT name FROM " + (company ? "companies" : "company_groups") + " WHERE id = ?", String.class, ownerId);
        String label = names.isEmpty() ? (company ? "Company #" : "Group #") + ownerId : names.getFirst();
        return new Owner(catalog.id(), company ? "company" : "group", ownerId, label);
    }

    public List<Grant> grants(Long scopeCatalog, Long accountId) {
        find(scopeCatalog, accountId);
        return jdbc.query("SELECT catalog_id, status FROM pos_account_catalogs WHERE account_id = ? ORDER BY catalog_id", (rs, row) -> new Grant(rs.getLong("catalog_id"), rs.getString("status")), accountId);
    }
    @Transactional
    public void grant(Long scopeCatalog, Long accountId, Long targetCatalog, boolean granted, String status) {
        updateGrants(scopeCatalog, accountId, List.of(new GrantChange(targetCatalog, granted, status)));
    }
    @Transactional
    public void updateGrants(Long scopeCatalog, Long accountId, List<GrantChange> changes) {
        find(scopeCatalog, accountId);
        if (changes == null || changes.size() > 200) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid permission changes.");
        var seen = new java.util.HashSet<Long>();
        for (var change : changes) {
            if (change == null || change.catalogId() == null || !seen.add(change.catalogId()) || (change.granted() && !validStatus(change.status())))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or duplicate membership change.");
            catalogs.findById(change.catalogId());
        }
        for (var change : changes) applyGrant(accountId, change);
    }
    private void applyGrant(Long accountId, GrantChange change) {
        Long targetCatalog = change.catalogId();
        boolean granted = change.granted();
        String status = change.status();
        if (!granted || "INACTIVE".equals(status)) jdbc.update("DELETE FROM pos_sessions WHERE account_id = ? AND catalog_id = ?", accountId, targetCatalog);
        if (!granted) {
            jdbc.update("DELETE FROM pos_account_catalogs WHERE account_id = ? AND catalog_id = ?", accountId, targetCatalog);
        } else if (jdbc.queryForObject("SELECT COUNT(*) FROM pos_account_catalogs WHERE account_id = ? AND catalog_id = ?", Integer.class, accountId, targetCatalog) == 0) {
            jdbc.update("INSERT INTO pos_account_catalogs (account_id, catalog_id, status) VALUES (?, ?, ?)", accountId, targetCatalog, status);
        } else {
            jdbc.update("UPDATE pos_account_catalogs SET status = ? WHERE account_id = ? AND catalog_id = ?", status, accountId, targetCatalog);
        }
        audit(accountId, targetCatalog, granted ? "membership.updated" : "membership.removed");
    }
    void audit(Long accountId, Long catalogId, String action) {
        jdbc.update("INSERT INTO pos_access_audit (account_id, catalog_id, action) VALUES (?, ?, ?)", accountId, catalogId, action);
    }
}
