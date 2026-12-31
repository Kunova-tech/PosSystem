package com.aiosnova.possystem.account;

import com.aiosnova.possystem.catalog.*;
import com.aiosnova.possystem.order.*;
import java.net.*;
import java.net.http.*;
import java.util.List;
import java.util.concurrent.*;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.core.io.ClassPathResource;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(classes = PosRuntimeIntegrationTest.App.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
 properties = {"POS_CATALOG_ID=1", "spring.profiles.active=database,pos-runtime-integration", "spring.config.import=", "server.port=0", "spring.autoconfigure.exclude=org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration,org.springframework.boot.flyway.autoconfigure.FlywayAutoConfiguration"})
class PosRuntimeIntegrationTest {
 @Configuration @Profile("pos-runtime-integration") @EnableAutoConfiguration @org.springframework.transaction.annotation.EnableTransactionManagement
 @Import({PosEntryController.class, PosCatalogController.class, PosSessionService.class, PosRuntimeFilter.class, OrderSocket.class, OrderSocketConfig.class})
 static class App {
  @Bean JdbcTemplate jdbc() {
   var ds = new JdbcDataSource(); ds.setURL("jdbc:h2:mem:" + java.util.UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1");
   var jdbc = new JdbcTemplate(ds);
   jdbc.execute("CREATE TABLE pos_catalogs (id BIGINT PRIMARY KEY)");
   jdbc.execute("CREATE TABLE companies (id BIGINT PRIMARY KEY, name VARCHAR(150))");
   jdbc.execute("CREATE TABLE company_groups (id BIGINT PRIMARY KEY, name VARCHAR(150))");
   jdbc.update("INSERT INTO companies (id, name) VALUES (10, 'Garden Bistro')");
   jdbc.update("INSERT INTO pos_catalogs VALUES (1), (2)");
   new ResourceDatabasePopulator(new ClassPathResource("db/migration/V27__create_pos_accounts_and_access.sql")).execute(ds);
   return jdbc;
  }
  @Bean PosCatalogService catalogs() {
   var service = mock(PosCatalogService.class);
   when(service.findById(1L)).thenReturn(new PosCatalog(1L, 10L, null));
   when(service.findById(2L)).thenReturn(new PosCatalog(2L, null, 20L));
   when(service.findForCompany(10L)).thenReturn(new PosCatalog(1L, 10L, null));
   when(service.findForGroup(20L)).thenReturn(new PosCatalog(2L, null, 20L));
   return service;
  }
  @Bean PosAccountService accounts(JdbcTemplate jdbc, PosCatalogService catalogs) { return new PosAccountService(jdbc, catalogs); }
  @Bean org.springframework.transaction.PlatformTransactionManager transactionManager(JdbcTemplate jdbc) {
   return new org.springframework.jdbc.datasource.DataSourceTransactionManager(jdbc.getDataSource());
  }
 }
 @Value("${local.server.port}") int port;
 @Autowired PosAccountService accounts;
 @Autowired OrderSocket socket;
 @Test void createAccountStoresSelectedGroupsAndCompaniesTogether() {
  var account = accounts.save(1L, null, new PosAccountService.Draft("new-multiple", "Multiple", "ACTIVE", "", "password-123", List.of(
   new PosAccountService.GrantChange(2L, true, "ACTIVE"))));
  assertEquals(List.of(1L, 2L), accounts.grants(1L, account.id()).stream().map(PosAccountService.Grant::catalogId).toList());
  var groupOnly = accounts.save(1L, null, new PosAccountService.Draft("new-group-only", "Group", "ACTIVE", "", "password-123", List.of(
   new PosAccountService.GrantChange(1L, false, null), new PosAccountService.GrantChange(2L, true, "ACTIVE"))));
  assertEquals(List.of(2L), accounts.grants(2L, groupOnly.id()).stream().map(PosAccountService.Grant::catalogId).toList());
  assertEquals(2L, accounts.authenticate("new-group-only", "password-123", null).catalogId());
  assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> accounts.save(1L, null,
   new PosAccountService.Draft("new-invalid", "Invalid", "ACTIVE", "", "password-123", List.of(new PosAccountService.GrantChange(2L, true, "INVALID")))));
  assertTrue(accounts.list(1L).stream().noneMatch(value -> value.username().equals("new-invalid")));
 }
 @Test void editSavesProfileAndAccessTogetherOrRollsBackBoth() {
  var account = accounts.save(1L, null, new PosAccountService.Draft("edit-user", "Before", "ACTIVE", "", "password-123"));
  assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> accounts.save(1L, account.id(),
   new PosAccountService.Draft("edit-user", "After", "ACTIVE", "", null, List.of(new PosAccountService.GrantChange(2L, true, "INVALID")))));
  assertEquals("Before", accounts.find(1L, account.id()).name());
  accounts.save(1L, account.id(), new PosAccountService.Draft("edit-user", "After", "ACTIVE", "", null, List.of(
   new PosAccountService.GrantChange(1L, false, null), new PosAccountService.GrantChange(2L, true, "ACTIVE"))));
  assertEquals("After", accounts.find(2L, account.id()).name());

  assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> accounts.find(1L, account.id()));
 }
 URI uri(String path) { return URI.create("http://127.0.0.1:" + port + path); }
 @Test void brandingUsesConfiguredCatalogBeforeLogin() throws Exception {
  try (var client = HttpClient.newHttpClient()) {
   var response = client.send(HttpRequest.newBuilder(uri("/api/pos-entry/branding?catalogId=2")).GET().build(),
    HttpResponse.BodyHandlers.ofString());
   assertEquals(200, response.statusCode(), response.body());
   assertEquals("{\"restaurantName\":\"Garden Bistro\"}", response.body());
  }
 }
 @Test void realLoginSessionRoutingWebSocketAndRevocation() throws Exception {
  var account = accounts.save(1L, null, new PosAccountService.Draft("integration-user", "User", "ACTIVE", "", "password-123"));
  accounts.grant(1L, account.id(), 2L, true, "ACTIVE");
  try (var client = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build()) {
   var anonymous = client.send(HttpRequest.newBuilder(uri("/api/pos-runtime/pos-catalogs/1")).GET().build(), HttpResponse.BodyHandlers.ofString());
   assertEquals(401, anonymous.statusCode());
   String body = "{\"username\":\"integration-user\",\"password\":\"password-123\",\"catalogId\":2}";
   var login = client.send(HttpRequest.newBuilder(uri("/api/pos-entry/login")).header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
   assertEquals(200, login.statusCode()); assertTrue(login.headers().allValues("set-cookie").stream().anyMatch(value -> value.contains("HttpOnly")));
   var own = client.send(HttpRequest.newBuilder(uri("/api/pos-runtime/pos-catalogs/1")).GET().build(), HttpResponse.BodyHandlers.ofString());
   assertEquals(200, own.statusCode(), own.body()); assertTrue(own.body().contains("10"));
   assertEquals(403, client.send(HttpRequest.newBuilder(uri("/api/pos-runtime/pos-catalogs/2")).GET().build(), HttpResponse.BodyHandlers.ofString()).statusCode());
   assertEquals(403, client.send(HttpRequest.newBuilder(uri("/api/pos-runtime/companies/10/pos-accounts")).GET().build(), HttpResponse.BodyHandlers.ofString()).statusCode());
   var messages = new LinkedBlockingQueue<String>();
   var closed = new CompletableFuture<Integer>();
   var listener = new WebSocket.Listener() {
    public void onOpen(WebSocket webSocket) { webSocket.request(1); }
    public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) { messages.add(data.toString()); webSocket.request(1); return CompletableFuture.completedFuture(null); }
    public CompletionStage<?> onClose(WebSocket webSocket, int code, String reason) { closed.complete(code); return CompletableFuture.completedFuture(null); }
   };
   var ws = client.newWebSocketBuilder().header("Origin", "http://localhost:5175").buildAsync(URI.create("ws://127.0.0.1:" + port + "/api/pos-runtime/companies/10/orders/live"), listener).get(10, TimeUnit.SECONDS);
   try {
    ws.sendText("ping", true).get(5, TimeUnit.SECONDS);
    assertEquals("pong", messages.poll(5, TimeUnit.SECONDS));
    socket.changed(1L); assertEquals("orders.changed", messages.poll(5, TimeUnit.SECONDS));
    accounts.grant(1L, account.id(), 1L, true, "INACTIVE");
    assertEquals(401, client.send(HttpRequest.newBuilder(uri("/api/pos-runtime/pos-catalogs/1")).GET().build(), HttpResponse.BodyHandlers.ofString()).statusCode());
    ws.sendText("ping", true).get(5, TimeUnit.SECONDS);
    assertNotNull(closed.get(5, TimeUnit.SECONDS));
   } finally { ws.abort(); }
  }
 }
}
