package com.aiosnova.possystem.order;

import java.util.Map;
import org.h2.jdbcx.JdbcConnectionPool;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.socket.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OrderUpdatesTest {
    @Test void broadcastsOnceAfterCommitAndNeverOnRollback() {
        var socket = mock(OrderSocket.class);
        var updates = new OrderUpdates(socket);
        var ds = JdbcConnectionPool.create("jdbc:h2:mem:order-updates", "sa", "");
        try {
            var tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
            tx.executeWithoutResult(status -> {
                updates.changed(1L); updates.changed(1L);
                verifyNoInteractions(socket);
            });
            verify(socket, times(1)).changed(1L);
            clearInvocations(socket);
            tx.executeWithoutResult(status -> { updates.changed(1L); status.setRollbackOnly(); });
            verifyNoInteractions(socket);
        } finally { ds.dispose(); }
    }
    @Test void notificationsAreCatalogScopedAndClosedClientsAreRemoved() throws Exception {
        var socket = new OrderSocket();
        var first = session("first", 1L);
        var other = session("other", 2L);
        socket.afterConnectionEstablished(first); socket.afterConnectionEstablished(other);
        socket.changed(1L);
        verify(first).sendMessage(argThat(message -> message instanceof TextMessage text && text.getPayload().equals("orders.changed")));
        verify(other, never()).sendMessage(any());
        socket.afterConnectionClosed(first, CloseStatus.NORMAL);
        clearInvocations(first);
        socket.changed(1L);
        verifyNoInteractions(first);
        socket.handleTextMessage(other, new TextMessage("ping"));
        verify(other).sendMessage(argThat(message -> message instanceof TextMessage text && text.getPayload().equals("pong")));
    }
    @Test void brokenClientDoesNotPreventOtherClientsReceivingUpdates() throws Exception {
        var socket = new OrderSocket();
        var broken = session("broken", 1L);
        var healthy = session("healthy", 1L);
        doThrow(new java.io.IOException("closed")).when(broken).sendMessage(any());
        socket.afterConnectionEstablished(broken); socket.afterConnectionEstablished(healthy);
        assertDoesNotThrow(() -> socket.changed(1L));
        verify(healthy).sendMessage(any());
        verify(broken).close();
    }
    private WebSocketSession session(String id, Long catalogId) {
        var session = mock(WebSocketSession.class);
        when(session.getId()).thenReturn(id);
        when(session.getAttributes()).thenReturn(Map.of("catalogId", catalogId));
        when(session.isOpen()).thenReturn(true);
        return session;
    }
}
