package com.aiosnova.possystem.account;

import com.aiosnova.possystem.catalog.*;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.web.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PosAccountServiceTest {
    JdbcTemplate jdbc;
    PosAccountService service;
    PosCatalogService catalogs;
    PosSessionService sessions;
    static final String[] MIGRATIONS = { "V27__create_pos_accounts_and_access.sql" };
    @BeforeEach void setup() {
        var ds = new JdbcDataSource(); ds.setURL("jdbc:h2:mem:" + java.util.UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1");
        jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE TABLE pos_catalogs (id BIGINT PRIMARY KEY)");
        jdbc.execute("CREATE TABLE companies (id BIGINT PRIMARY KEY, name VARCHAR(150))");
        jdbc.execute("CREATE TABLE company_groups (id BIGINT PRIMARY KEY, name VARCHAR(150))");
        jdbc.update("INSERT INTO pos_catalogs VALUES (1), (2), (3)");
        jdbc.update("INSERT INTO companies VALUES (10, 'Company A'), (30, 'Company C')");
        jdbc.update("INSERT INTO company_groups VALUES (20, 'Group B')");
        for (String migration : MIGRATIONS) new ResourceDatabasePopulator(new ClassPathResource("db/migration/" + migration)).execute(ds);
        catalogs = mock(PosCatalogService.class);
        when(catalogs.findById(1L)).thenReturn(new PosCatalog(1L, 10L, null));
        when(catalogs.findById(2L)).thenReturn(new PosCatalog(2L, null, 20L));
        when(catalogs.findById(3L)).thenReturn(new PosCatalog(3L, 30L, null));
        when(catalogs.findForCompany(10L)).thenReturn(new PosCatalog(1L, 10L, null));
        when(catalogs.findForGroup(20L)).thenReturn(new PosCatalog(2L, null, 20L));
        service = new PosAccountService(jdbc, catalogs); sessions = new PosSessionService(jdbc, catalogs);
    }
    PosAccountService.Draft draft(String username, String password) { return new PosAccountService.Draft(username, "Alice", "ACTIVE", "Note", password); }
    PosAccountService.Account alice() { return service.save(1L, null, draft("Alice", "password-123")); }
    MockHttpServletRequest request(org.springframework.http.HttpHeaders headers) {
        var request = new MockHttpServletRequest();
        String token = headers.get("Set-Cookie").stream().filter(value -> value.startsWith("pos_session=")).findFirst().orElseThrow().split(";", 2)[0].substring("pos_session=".length());
        String csrf = headers.get("Set-Cookie").stream().filter(value -> value.startsWith("pos_csrf=")).findFirst().orElseThrow().split(";", 2)[0].substring("pos_csrf=".length());
        request.setCookies(new jakarta.servlet.http.Cookie("pos_session", token)); request.addHeader("X-POS-CSRF", csrf); return request;
    }
    @Test void accountCanBeCreatedAndLoginWithoutAnyTerminal() {
        var account = alice();

        assertEquals("alice", account.username());
        var access = service.authenticate("ALICE", "password-123", null);
        assertEquals(1L, access.catalogId()); assertEquals(10L, access.companyId());
        assertEquals("Company A", access.companies().getFirst().name());
        assertNotEquals("password-123", jdbc.queryForObject("SELECT password_hash FROM pos_accounts", String.class));
    }
    @Test void standaloneRuntimeRequiresExactCatalogAccessWithoutRoleRestrictions() {
        var account = alice();
        assertEquals(1L, service.authenticateRuntime("alice", "password-123", 1L).catalogId());
        assertThrows(ResponseStatusException.class, () -> service.authenticateRuntime("alice", "password-123", 3L));
        assertThrows(ResponseStatusException.class, () -> sessions.issue(account.id(), 3L, new MockHttpServletRequest()));
        service.grant(1L, account.id(), 3L, true, "ACTIVE");
        assertEquals(3L, service.authenticateRuntime("alice", "password-123", 3L).catalogId());
        var request = request(sessions.issue(account.id(), 3L, new MockHttpServletRequest()));
        assertEquals(3L, sessions.authenticate(request, true).catalogId());
        service.grant(1L, account.id(), 3L, true, "INACTIVE");
        assertThrows(ResponseStatusException.class, () -> service.authenticateRuntime("alice", "password-123", 3L));
        assertThrows(ResponseStatusException.class, () -> sessions.authenticate(request, false));
        service.grant(1L, account.id(), 3L, true, "ACTIVE");
        assertEquals(3L, service.authenticateRuntime("alice", "password-123", 3L).catalogId());
        service.grant(1L, account.id(), 3L, false, null);
        assertThrows(ResponseStatusException.class, () -> service.authenticateRuntime("alice", "password-123", 3L));
    }
    @Test void oneIdentityCanSelectMultipleAuthorizedCompaniesAndGroups() {
        var account = alice(); service.grant(1L, account.id(), 2L, true, "ACTIVE");
        var discovery = service.authenticate("alice", "password-123", null);
        assertNull(discovery.catalogId()); assertEquals(2, discovery.companies().size());
        assertEquals(1L, service.authenticate("alice", "password-123", 1L).catalogId());
        var group = service.authenticate("alice", "password-123", 2L);
        assertEquals(20L, group.groupId()); assertNull(group.companyId());
        assertEquals(account.id(), service.list(2L).getFirst().id());
        assertThrows(ResponseStatusException.class, () -> service.authenticate("alice", "password-123", 3L));
    }
    @Test void removingOneMembershipPreservesIdentityAndOtherCompanies() {
        var account = alice(); service.grant(1L, account.id(), 2L, true, "ACTIVE");
        service.delete(1L, account.id());
        assertTrue(service.list(1L).isEmpty()); assertEquals(account.id(), service.list(2L).getFirst().id());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM pos_accounts", Integer.class));
        assertThrows(ResponseStatusException.class, () -> service.authenticate("alice", "password-123", 1L));
        assertEquals(2L, service.authenticate("alice", "password-123", 2L).catalogId());
    }
    @Test void companyDisableDoesNotDisableOtherMemberships() {
        var account = alice(); service.grant(1L, account.id(), 2L, true, "ACTIVE");
        var a = request(sessions.issue(account.id(), 1L, new MockHttpServletRequest()));
        var b = request(sessions.issue(account.id(), 2L, new MockHttpServletRequest()));
        service.grant(1L, account.id(), 2L, true, "INACTIVE");
        assertThrows(ResponseStatusException.class, () -> service.authenticate("alice", "password-123", 2L));
        assertThrows(ResponseStatusException.class, () -> sessions.authenticate(b, false));
        assertEquals(1L, sessions.authenticate(a, false).catalogId());
    }
    @Test void globalDisableAndPasswordChangesRevokeSessions() {
        var account = alice(); var a = request(sessions.issue(account.id(), 1L, new MockHttpServletRequest()));
        service.save(1L, account.id(), draft("alice", "new-password"));
        assertThrows(ResponseStatusException.class, () -> sessions.authenticate(a, false));
        assertThrows(ResponseStatusException.class, () -> service.authenticate("alice", "password-123", 1L));
        assertEquals(1L, service.authenticate("alice", "new-password", 1L).catalogId());
        service.save(1L, account.id(), new PosAccountService.Draft("alice", "Alice", "INACTIVE", "", null));
        assertThrows(ResponseStatusException.class, () -> service.authenticate("alice", "new-password", 1L));
    }
    @Test void blankPasswordPreservesHashAndOtherCompanyGrants() {
        var account = alice(); service.grant(1L, account.id(), 2L, true, "ACTIVE");
        String hash = jdbc.queryForObject("SELECT password_hash FROM pos_accounts", String.class);
        service.save(1L, account.id(), draft("alice", ""));
        assertEquals(hash, jdbc.queryForObject("SELECT password_hash FROM pos_accounts", String.class));
        assertEquals(2L, service.authenticate("alice", "password-123", 2L).catalogId());
    }
    @Test void revokedFinalMembershipCannotLogin() {
        var account = alice(); service.grant(1L, account.id(), 1L, false, null);
        assertThrows(ResponseStatusException.class, () -> service.authenticate("alice", "password-123", null));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM pos_accounts", Integer.class));
    }
    @Test void validationAndScopeChecksRejectInvalidChanges() {
        var account = alice();
        assertThrows(ResponseStatusException.class, () -> service.find(2L, account.id()));
        assertThrows(ResponseStatusException.class, () -> service.save(2L, account.id(), draft("alice", null)));
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> service.save(1L, null, draft("ALICE", "password-123"))).getStatusCode().value());
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> service.save(1L, null, draft("bob", "short"))).getStatusCode().value());
        assertThrows(ResponseStatusException.class, () -> service.grant(1L, account.id(), 2L, true, "INVALID"));
    }
    @Test void sessionsRequireCsrfRotateExpireAndLogout() {
        var account = alice();
        var a = request(sessions.issue(account.id(), 1L, new MockHttpServletRequest()));
        assertEquals(account.id(), sessions.authenticate(a, true).accountId());
        a.removeHeader("X-POS-CSRF");
        assertEquals(403, assertThrows(ResponseStatusException.class, () -> sessions.authenticate(a, true)).getStatusCode().value());
        var b = request(sessions.issue(account.id(), 1L, a));
        assertThrows(ResponseStatusException.class, () -> sessions.authenticate(a, false));
        sessions.logout(b); assertThrows(ResponseStatusException.class, () -> sessions.authenticate(b, false));
        var c = request(sessions.issue(account.id(), 1L, new MockHttpServletRequest()));
        jdbc.update("UPDATE pos_sessions SET expires_at = ?", java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)));
        assertThrows(ResponseStatusException.class, () -> sessions.authenticate(c, false));
    }
    @Test void runtimeBoundaryChecksScopeAndAllowsFloorEditingWithoutRoleRestrictions() throws Exception {
        var account = alice(); service.grant(1L, account.id(), 2L, true, "ACTIVE");
        var filter = new PosRuntimeFilter(sessions, catalogs);
        var a = request(sessions.issue(account.id(), 1L, new MockHttpServletRequest()));
        a.setMethod("GET"); a.setRequestURI("/api/pos-runtime/companies/10/orders");
        var called = new java.util.concurrent.atomic.AtomicBoolean();
        filter.doFilter(a, new MockHttpServletResponse(), (req, res) -> { assertEquals("/api/companies/10/orders", ((jakarta.servlet.http.HttpServletRequest) req).getRequestURI()); called.set(true); }); assertTrue(called.get());
        a.setRequestURI("/api/pos-runtime/groups/20/orders"); var response = new MockHttpServletResponse();
        filter.doFilter(a, response, (req, res) -> fail("Other company")); assertEquals(403, response.getStatus());
        a.setRequestURI("/api/pos-runtime/companies/10/tables/layout"); a.setMethod("PUT"); response = new MockHttpServletResponse();
        called.set(false); filter.doFilter(a, response, (req, res) -> called.set(true)); assertTrue(called.get());
        a.setRequestURI("/api/pos-runtime/pos-catalogs/1/table-background"); a.setMethod("POST");
        called.set(false); filter.doFilter(a, new MockHttpServletResponse(), (req, res) -> called.set(true)); assertTrue(called.get());
        var b = request(sessions.issue(account.id(), 2L, new MockHttpServletRequest()));
        b.setRequestURI("/api/pos-runtime/groups/20/tables/layout"); b.setMethod("PUT");
        called.set(false); filter.doFilter(b, new MockHttpServletResponse(), (req, res) -> called.set(true)); assertTrue(called.get());
        b.setRequestURI("/api/pos-runtime/groups/20/pos-accounts"); response = new MockHttpServletResponse();
        filter.doFilter(b, response, (req, res) -> fail("Not an administrator")); assertEquals(403, response.getStatus());
    }
    @Test void cleanSchemaHasNoTerminalTablesOrRoleColumns() {
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.tables WHERE LOWER(table_name) IN ('pos_cashiers', 'pos_account_cashiers')", Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.columns WHERE LOWER(table_name) = 'pos_account_catalogs' AND LOWER(column_name) = 'role'", Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.columns WHERE LOWER(table_name) = 'pos_sessions' AND LOWER(column_name) = 'cashier_id'", Integer.class));
    }
    @Test void batchCanRemoveSourceAndAddAnotherScope() {
        var account = alice();
        service.grant(1L, account.id(), 2L, true, "ACTIVE");
        service.updateGrants(1L, account.id(), java.util.List.of(
            new PosAccountService.GrantChange(1L, false, null),
            new PosAccountService.GrantChange(3L, true, "ACTIVE")));
        var grants = service.grants(2L, account.id());
        assertEquals(java.util.List.of(2L, 3L), grants.stream().map(PosAccountService.Grant::catalogId).toList());

    }
    @Test void invalidBatchDoesNotApplyEarlierChanges() {
        var account = alice();
        assertThrows(ResponseStatusException.class, () -> service.updateGrants(1L, account.id(), java.util.List.of(
            new PosAccountService.GrantChange(1L, false, null),
            new PosAccountService.GrantChange(2L, true, "INVALID"))));
        assertEquals(1, service.grants(1L, account.id()).size());
        assertThrows(ResponseStatusException.class, () -> service.updateGrants(1L, account.id(), java.util.List.of(
            new PosAccountService.GrantChange(1L, false, null),
            new PosAccountService.GrantChange(1L, true, "ACTIVE"))));
        assertEquals(1, service.grants(1L, account.id()).size());
    }
}
