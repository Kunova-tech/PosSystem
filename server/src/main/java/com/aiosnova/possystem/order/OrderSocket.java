package com.aiosnova.possystem.order;

import java.io.IOException;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;

@Component
@Profile("database")
public class OrderSocket extends TextWebSocketHandler {
    private record Client(Long catalogId, WebSocketSession session) {}
    private final ConcurrentHashMap<String, Client> clients = new ConcurrentHashMap<>();

    @Override public void afterConnectionEstablished(WebSocketSession session) {
        clients.put(session.getId(), new Client((Long) session.getAttributes().get("catalogId"),
                new ConcurrentWebSocketSessionDecorator(session, 1000, 4096)));
    }
    @Override protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        if ("ping".equals(message.getPayload())) send(session.getId(), "pong");
    }
    @Override public void afterConnectionClosed(WebSocketSession session, CloseStatus status) { clients.remove(session.getId()); }
    @Override public void handleTransportError(WebSocketSession session, Throwable error) { close(session.getId()); }

    public void changed(Long catalogId) {
        clients.forEach((id, client) -> {
            if (catalogId.equals(client.catalogId())) send(id, "orders.changed");
        });
    }
    public void tablesChanged(Long catalogId) {
        clients.forEach((id, client) -> {
            if (catalogId.equals(client.catalogId())) send(id, "tables.changed");
        });
    }
    public void backgroundChanged(Long catalogId) {
        clients.forEach((id, client) -> {
            if (catalogId.equals(client.catalogId())) send(id, "tables.background.changed");
        });
    }
    public void layoutChanged(Long catalogId) {
        clients.forEach((id, client) -> {
            if (catalogId.equals(client.catalogId())) send(id, "tables.layout.changed");
        });
    }
    private void send(String id, String message) {
        var client = clients.get(id);
        if (client == null) return;
        var guard = client.session().getAttributes().get("posSessionGuard");
        if (guard instanceof java.util.function.BooleanSupplier permitted && !permitted.getAsBoolean()) { close(id); return; }
        try {
            if (client.session().isOpen()) client.session().sendMessage(new TextMessage(message));
            else close(id);
        } catch (IOException | RuntimeException failure) { close(id); }
    }
    private void close(String id) {
        var client = clients.remove(id);
        if (client != null) try { client.session().close(); } catch (IOException ignored) { }
    }
}
