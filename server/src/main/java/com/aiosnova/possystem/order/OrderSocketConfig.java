package com.aiosnova.possystem.order;

import com.aiosnova.possystem.catalog.PosCatalogService;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.server.HandshakeInterceptor;

@Configuration
@Profile("database")
@EnableWebSocket
public class OrderSocketConfig implements WebSocketConfigurer {
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.aiosnova.possystem.account.PosSessionService sessions;
    private final OrderSocket socket;
    private final PosCatalogService catalogs;
    @Value("${possystem.websocket.allowed-origins:}")
    private String[] allowedOrigins;
    public OrderSocketConfig(OrderSocket socket, PosCatalogService catalogs) { this.socket = socket; this.catalogs = catalogs; }
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        // Keep Spring's same-origin restriction, matching the existing private HTTP APIs.
        registry.addHandler(socket, "/api/companies/*/orders/live", "/api/groups/*/orders/live")
                .setAllowedOrigins(allowedOrigins)
                .addInterceptors(new HandshakeInterceptor() {
                    @Override public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                            WebSocketHandler handler, Map<String, Object> attributes) {
                        var path = request.getURI().getPath().split("/");
                        if (path.length != 6 || !path[3].matches("[1-9][0-9]*")) { response.setStatusCode(HttpStatus.BAD_REQUEST); return false; }
                        try {
                            Long id = Long.valueOf(path[3]);
                            attributes.put("catalogId", ("companies".equals(path[2]) ? catalogs.findForCompany(id) : catalogs.findForGroup(id)).id());
                            if (request instanceof org.springframework.http.server.ServletServerHttpRequest servlet && servlet.getServletRequest().getAttribute("posActor") != null) {
                                if (sessions == null) { response.setStatusCode(HttpStatus.UNAUTHORIZED); return false; }
                                var actor = sessions.authenticate(servlet.getServletRequest(), false);
                                if (!actor.catalogId().equals(attributes.get("catalogId"))) { response.setStatusCode(HttpStatus.FORBIDDEN); return false; }
                                String sessionToken = com.aiosnova.possystem.account.PosSessionService.cookie(servlet.getServletRequest(), "pos_session");
                                attributes.put("posSessionGuard", (java.util.function.BooleanSupplier) () -> {
                                    try { sessions.authenticateToken(sessionToken); return true; }
                                    catch (RuntimeException failure) { return false; }
                                });
                            }
                            return true;
                        } catch (RuntimeException failure) { response.setStatusCode(HttpStatus.NOT_FOUND); return false; }
                    }
                    @Override public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                            WebSocketHandler handler, Exception exception) { }
                });
    }
}
