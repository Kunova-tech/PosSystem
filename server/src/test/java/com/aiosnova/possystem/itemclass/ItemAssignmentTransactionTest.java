package com.aiosnova.possystem.itemclass;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.item.Item;
import com.aiosnova.possystem.item.ItemPriceRepository;
import com.aiosnova.possystem.item.ItemPriceRequest;
import com.aiosnova.possystem.item.ItemRepository;
import com.aiosnova.possystem.item.ItemService;
import com.aiosnova.possystem.item.ProductMode;
import com.aiosnova.possystem.item.UpdateItemRequest;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentRepository.Availability;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentRepository.Link;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

class ItemAssignmentTransactionTest {
    @Test
    void cycleAfterAssignmentInsertRollsBackTheWholeItemEdit() {
        var items = mock(ItemRepository.class);
        var prices = mock(ItemPriceRepository.class);
        var assignments = mock(ItemClassAssignmentRepository.class);
        var target = new ItemService(items, prices, mock(CategoryRepository.class),
                new ItemClassAssignmentService(assignments));

        // Exercise Spring's real @Transactional boundary without connecting to a database.
        var transactions = mock(PlatformTransactionManager.class);
        var transaction = mock(TransactionStatus.class);
        when(transactions.getTransaction(any())).thenReturn(transaction);
        var interceptor = new TransactionInterceptor();
        interceptor.setTransactionManager(transactions);
        interceptor.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        var proxy = new ProxyFactory(target);
        proxy.addAdvice(interceptor);
        var service = (ItemService) proxy.getProxy();

        var current = new Item(10L, 1L, null, "TEA", "Tea", "Tea", null, null, null,
                null, "CUP", BigDecimal.ZERO, null, false, false, false, false, ProductMode.ITEM, "ACTIVE", null, null);
        var row = new ItemClassAssignmentRequest(7L, 0, 2, 0, PricingMode.INCLUDED);
        var request = new UpdateItemRequest("TEA", "Tea", "New description", null, null, null, null,
                "CUP", BigDecimal.ZERO, BigDecimal.ZERO, null, null, false, false, false, false, "ACTIVE",
                List.of(new ItemPriceRequest(null, "Regular", BigDecimal.ONE, true)), ProductMode.ITEM, List.of(row));
        when(items.lockActiveCatalog(1L)).thenReturn(true);
        when(items.findById(1L, 10L)).thenReturn(Optional.of(current));
        when(items.update(any())).thenReturn(1);
        when(assignments.availability(1L, Set.of(7L))).thenReturn(List.of(
                new Availability(7L, ItemClassType.ITEM, "ACTIVE", 1, 0)));
        when(assignments.links(1L)).thenReturn(List.of(new Link(10L, 7L, false), new Link(10L, 7L, true)));

        assertThrows(ResponseStatusException.class, () -> service.update(1L, 10L, request));
        var order = inOrder(transactions, items, assignments);
        order.verify(transactions).getTransaction(any());
        order.verify(items).lockActiveCatalog(1L);
        order.verify(items).update(any());
        order.verify(assignments).create(1L, 10L, row);
        order.verify(assignments).links(1L);
        order.verify(transactions).rollback(transaction);
        verify(transactions, never()).commit(any());
        verify(prices, never()).clearDefaults(any(), any());
    }
}
