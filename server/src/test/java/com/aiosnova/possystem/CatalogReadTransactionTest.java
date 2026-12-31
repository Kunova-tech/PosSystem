package com.aiosnova.possystem;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogRepository;
import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.category.*;
import com.aiosnova.possystem.item.ItemRepository;
import com.aiosnova.possystem.itemclass.*;
import com.aiosnova.possystem.payment.PaymentMethodController;
import com.aiosnova.possystem.payment.PaymentMethodReadService;
import com.aiosnova.possystem.payment.PaymentMethodService;
import java.sql.Connection;
import java.util.List;
import java.util.Optional;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class CatalogReadTransactionTest {
    private final DataSource source = mock(DataSource.class);
    private final Connection connection = mock(Connection.class);
    private final PosCatalogRepository catalogs = mock(PosCatalogRepository.class);
    private final CategoryRepository categories = mock(CategoryRepository.class);
    private final PaymentMethodService methods = mock(PaymentMethodService.class);
    private final ItemClassRepository classes = mock(ItemClassRepository.class);
    private final ItemClassOptionRepository options = mock(ItemClassOptionRepository.class);
    private final TransactionInterceptor transactions = new TransactionInterceptor();
    private MockMvc mvc;

    @BeforeEach
    void setUp() throws Exception {
        when(source.getConnection()).thenReturn(connection);
        when(connection.getAutoCommit()).thenReturn(true);
        transactions.setTransactionManager(new DataSourceTransactionManager(source));
        transactions.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        var catalog = transactional(new PosCatalogService(catalogs));
        var category = transactional(new CategoryService(categories));
        var itemClass = transactional(new ItemClassService(classes, options,
                mock(ItemRepository.class), mock(ItemClassAssignmentService.class)));
        var categoryReads = transactional(new CategoryReadService(catalog, category));
        var classReads = transactional(new ItemClassReadService(catalog, itemClass));
        var paymentMethods = transactional(methods);
        var methodReads = transactional(new PaymentMethodReadService(catalog, paymentMethods));
        mvc = MockMvcBuilders.standaloneSetup(
                new PaymentMethodController(catalog, paymentMethods, methodReads),
                new CategoryController(category, catalog, categoryReads),
                new GroupCategoryController(category, catalog, categoryReads),
                new ItemClassController(itemClass, catalog, classReads),
                new GroupItemClassController(itemClass, catalog, classReads)).build();
        when(catalogs.findActiveByCompanyId(1L)).thenReturn(Optional.of(new PosCatalog(101L, 1L, null)));
        when(catalogs.findActiveByGroupId(1L)).thenReturn(Optional.of(new PosCatalog(202L, null, 1L)));
    }

    @SuppressWarnings("unchecked")
    private <T> T transactional(T target) {
        var proxy = new ProxyFactory(target);
        proxy.addAdvice(transactions);
        return (T) proxy.getProxy();
    }

    @ParameterizedTest
    @CsvSource({"companies,101,true", "groups,202,false"})
    void paymentMethodsShareTheCatalogTransaction(String owner, Long id, boolean activeOnly) throws Exception {
        mvc.perform(get("/api/" + owner + "/1/payment-methods").param("activeOnly", String.valueOf(activeOnly)))
                .andExpect(status().isOk());

        verify(source).getConnection();
        var order = inOrder(connection, catalogs, methods);
        order.verify(connection).setReadOnly(true);
        order.verify(connection).setAutoCommit(false);
        if (owner.equals("companies")) order.verify(catalogs).findActiveByCompanyId(1L);
        else order.verify(catalogs).findActiveByGroupId(1L);
        order.verify(methods).list(id, activeOnly);
        order.verify(connection).commit();
        verify(connection).commit();
        verify(connection, never()).rollback();
    }

    @Test
    void missingCatalogStopsBeforeReadingPaymentMethods() throws Exception {
        mvc.perform(get("/api/groups/2/payment-methods")).andExpect(status().isNotFound());
        verifyNoInteractions(methods);
        verify(connection).rollback();
        verify(connection, never()).commit();
    }

    @ParameterizedTest
    @CsvSource({
            "companies,101,categories", "groups,202,categories",
            "companies,101,categories/7", "groups,202,categories/7",
            "companies,101,item-classes", "groups,202,item-classes",
            "companies,101,item-classes/7", "groups,202,item-classes/7",
            "companies,101,item-classes/selectable-items", "groups,202,item-classes/selectable-items"
    })
    void resolvesOwnerAndReadsWithinOneTransaction(String owner, Long id, String path) throws Exception {
        when(categories.findById(id, 7L)).thenReturn(Optional.of(new Category(7L, id, null,
                "C", "Coffee", null, null, 0, "ACTIVE", null, null)));
        when(classes.findById(id, 7L)).thenReturn(Optional.of(new ItemClass(7L, id, "T", "Topping",
                ItemClassType.ITEM, null, "ACTIVE", null, null, null)));

        mvc.perform(get("/api/" + owner + "/1/" + path)).andExpect(status().isOk());

        verify(source).getConnection();
        var order = inOrder(connection, catalogs, categories, classes, options);
        order.verify(connection).setReadOnly(true);
        order.verify(connection).setAutoCommit(false);
        if (owner.equals("companies")) order.verify(catalogs).findActiveByCompanyId(1L);
        else order.verify(catalogs).findActiveByGroupId(1L);
        switch (path) {
            case "categories" -> order.verify(categories).findAllByCatalogId(id);
            case "categories/7" -> order.verify(categories).findById(id, 7L);
            case "item-classes" -> order.verify(classes).findAllByCatalogId(id);
            case "item-classes/7" -> {
                order.verify(classes).findById(id, 7L);
                order.verify(options).findByClassId(id, 7L);
            }
            case "item-classes/selectable-items" -> order.verify(options).findSelectableItems(id);
            default -> throw new AssertionError(path);
        }
        order.verify(connection).commit();
        verify(connection, never()).rollback();
        verifyNoMoreInteractions(catalogs, categories, classes, options);
    }

    @Test
    void missingCatalogStopsBeforeReadingCategories() throws Exception {
        mvc.perform(get("/api/companies/2/categories")).andExpect(status().isNotFound());
        verifyNoInteractions(categories);
        verify(connection).rollback();
        verify(connection, never()).commit();
    }

    @ParameterizedTest
    @CsvSource({"companies,101", "groups,202"})
    void previewUsesOneTransactionForBothClasses(String owner, Long catalogId) throws Exception {
        var ids = List.of(7L, 8L);
        when(classes.findPreviewRows(catalogId, ids)).thenReturn(ids.stream().map(id ->
                new ItemClassRepository.PreviewRow(new ItemClass(id, catalogId, "T" + id, "Topping",
                        ItemClassType.ITEM, null, "ACTIVE", null, null, null), null)).toList());
        mvc.perform(get("/api/" + owner + "/1/item-classes/batch").param("ids", "7,8"))
                .andExpect(status().isOk());
        verify(source).getConnection();
        verify(connection).setReadOnly(true);
        verify(classes).findPreviewRows(catalogId, ids);
        verifyNoInteractions(options);
        verify(connection).commit();
    }

    @Test
    void missingClassRollsBackWithoutCommittingCatalogLookup() throws Exception {
        mvc.perform(get("/api/groups/1/item-classes/7")).andExpect(status().isNotFound());
        verify(classes).findById(202L, 7L);
        verifyNoInteractions(options);
        verify(connection).rollback();
        verify(connection, never()).commit();
    }
}
