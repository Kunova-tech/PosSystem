package com.aiosnova.possystem.item;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogRepository;
import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentService;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ItemListTransactionTest {
    private final DataSource source = mock(DataSource.class);
    private final Connection connection = mock(Connection.class);
    private final PosCatalogRepository catalogs = mock(PosCatalogRepository.class);
    private final ItemRepository items = mock(ItemRepository.class);
    private final TransactionInterceptor transactions = new TransactionInterceptor();
    private ItemListService lists;

    @BeforeEach
    void setUp() throws SQLException {
        when(source.getConnection()).thenReturn(connection);
        when(connection.getAutoCommit()).thenReturn(true);
        transactions.setTransactionManager(new DataSourceTransactionManager(source));
        transactions.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        var service = new ItemService(items, mock(ItemPriceRepository.class),
                mock(CategoryRepository.class), mock(ItemClassAssignmentService.class));
        lists = transactional(new ItemListService(transactional(new PosCatalogService(catalogs)), transactional(service)));
    }

    // Proxy all three services so separate transactions would cause extra JDBC calls.
    @SuppressWarnings("unchecked")
    private <T> T transactional(T target) {
        var factory = new ProxyFactory(target);
        factory.addAdvice(transactions);
        return (T) factory.getProxy();
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void resolvesOwnerAndReadsItemsInOneReadOnlyTransaction(boolean group) throws SQLException {
        when(catalogs.findActiveByCompanyId(1L)).thenReturn(Optional.of(new PosCatalog(101L, 1L, null)));
        when(catalogs.findActiveByGroupId(1L)).thenReturn(Optional.of(new PosCatalog(202L, null, 1L)));

        assertEquals(List.of(), group ? lists.findAllForGroup(1L) : lists.findAllForCompany(1L));

        verify(source).getConnection();
        var order = inOrder(connection, catalogs, items);
        order.verify(connection).setReadOnly(true);
        order.verify(connection).setAutoCommit(false);
        if (group) order.verify(catalogs).findActiveByGroupId(1L);
        else order.verify(catalogs).findActiveByCompanyId(1L);
        order.verify(items).findAllByCatalogId(group ? 202L : 101L);
        order.verify(connection).commit();
        verify(connection, never()).rollback();
    }

    @Test
    void missingCatalogStopsBeforeReadingItems() throws SQLException {
        var failure = assertThrows(ResponseStatusException.class, () -> lists.findAllForCompany(1L));
        assertEquals(404, failure.getStatusCode().value());
        verifyNoInteractions(items);
        verify(connection).rollback();
        verify(connection, never()).commit();
    }

    @Test
    void failedListReadRollsBackWithoutAnEarlierCatalogCommit() throws SQLException {
        when(catalogs.findActiveByGroupId(1L)).thenReturn(Optional.of(new PosCatalog(202L, null, 1L)));
        when(items.findAllByCatalogId(202L)).thenThrow(new IllegalStateException("Read failed"));
        assertThrows(IllegalStateException.class, () -> lists.findAllForGroup(1L));
        verify(source).getConnection();
        verify(connection).rollback();
        verify(connection, never()).commit();
    }
}
