package com.aiosnova.possystem.order;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(classes = OrderSocketIntegrationTest.App.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"spring.profiles.active=database", "spring.config.import=", "server.port=0",
                "spring.autoconfigure.exclude=org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration,org.springframework.boot.flyway.autoconfigure.FlywayAutoConfiguration"})
class OrderSocketIntegrationTest {
    @Configuration
    @EnableAutoConfiguration
    @Import({OrderSocket.class, OrderSocketConfig.class, OrderController.class})
    static class App {
        @Bean OrderService orders() { return mock(OrderService.class); }
        @Bean PosCatalogService catalogs() {
            var catalogs = mock(PosCatalogService.class);
            when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
            when(catalogs.findForGroup(2L)).thenReturn(new PosCatalog(202L, null, 2L));
            return catalogs;
        }
    }
    @Autowired OrderSocket socket;
    @Value("${local.server.port}") int port;

    @Test void realHandshakeRoutesMessagesToTheResolvedOwnerAndSupportsHeartbeat() throws Exception {
        var first = new Messages();
        var other = new Messages();
        try (var client = HttpClient.newHttpClient()) {
            var a = client.newWebSocketBuilder().header("Origin", "http://localhost:5175")
                    .buildAsync(URI.create("ws://127.0.0.1:" + port + "/api/companies/1/orders/live"), first).get(10, TimeUnit.SECONDS);
            var b = client.newWebSocketBuilder().header("Origin", "http://localhost:5175")
                    .buildAsync(URI.create("ws://127.0.0.1:" + port + "/api/groups/2/orders/live"), other).get(10, TimeUnit.SECONDS);
            try {
                socket.changed(101L);
                assertEquals("orders.changed", first.messages.poll(5, TimeUnit.SECONDS));
                b.sendText("ping", true).get(5, TimeUnit.SECONDS);
                assertEquals("pong", other.messages.poll(5, TimeUnit.SECONDS));
                socket.changed(202L);
                assertEquals("orders.changed", other.messages.poll(5, TimeUnit.SECONDS));
            } finally { a.abort(); b.abort(); }
        }
    }
    static class Messages implements WebSocket.Listener {
        final BlockingQueue<String> messages = new LinkedBlockingQueue<>();
        final StringBuilder buffer = new StringBuilder();
        @Override public void onOpen(WebSocket socket) { socket.request(1); }
        @Override public CompletionStage<?> onText(WebSocket socket, CharSequence data, boolean last) {
            buffer.append(data);
            if (last) { messages.add(buffer.toString()); buffer.setLength(0); }
            socket.request(1);
            return CompletableFuture.completedFuture(null);
        }
    }
}
