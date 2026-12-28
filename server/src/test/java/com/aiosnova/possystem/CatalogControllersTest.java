package com.aiosnova.possystem;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryController;
import com.aiosnova.possystem.category.CategoryReadService;
import com.aiosnova.possystem.category.CategoryService;
import com.aiosnova.possystem.category.GroupCategoryController;
import com.aiosnova.possystem.item.GroupItemController;
import com.aiosnova.possystem.item.Item;
import com.aiosnova.possystem.item.ProductMode;
import com.aiosnova.possystem.itemclass.ItemClassAssignment;
import com.aiosnova.possystem.itemclass.PricingMode;
import com.aiosnova.possystem.item.ItemController;
import com.aiosnova.possystem.item.ItemListService;
import com.aiosnova.possystem.item.ItemPrice;
import com.aiosnova.possystem.item.ItemResponse;
import com.aiosnova.possystem.item.ItemService;
import com.aiosnova.possystem.item.ItemCodeConflictException;
import com.aiosnova.possystem.item.ItemNameConflictException;
import com.aiosnova.possystem.item.ItemQuantityConflictException;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class CatalogControllersTest {
    private CategoryService categories;
    private ItemService items;
    private PosCatalogService catalogs;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        categories = mock(CategoryService.class);
        items = mock(ItemService.class);
        catalogs = mock(PosCatalogService.class);
        // Owner and catalog IDs deliberately differ; company/group IDs deliberately match.
        when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
        when(catalogs.findForGroup(1L)).thenReturn(new PosCatalog(202L, null, 1L));
        var lists = new ItemListService(catalogs, items);
        var categoryReads = new CategoryReadService(catalogs, categories);
        mvc = MockMvcBuilders.standaloneSetup(
                new CategoryController(categories, catalogs, categoryReads),
                new GroupCategoryController(categories, catalogs, categoryReads),
                new ItemController(items, catalogs, lists), new GroupItemController(items, catalogs, lists)).build();
    }

    private String base(boolean group) {
        return group ? "/api/groups/1" : "/api/companies/1";
    }

    private long catalogId(boolean group) {
        return group ? 202L : 101L;
    }

    private Category category(long catalogId) {
        return new Category(7L, catalogId, null, "001", "Food", null, null, 0, "ACTIVE", null, null);
    }

    private String itemBody() {
        return """
                {"code":"001","name":"Coffee","description":"Coffee","uomCode":"CUP",
                 "itemQuantity":1,"expectedItemQuantity":1,"status":"ACTIVE",
                 "weighingItem":false,"lotTracking":false,"openItem":false,
                 "prices":[{"priceName":"Regular","sellingPrice":10,"isDefault":true}]}
                """;
    }

    private ItemResponse item(long catalogId) {
        return ItemResponse.from(new Item(7L, catalogId, null, "001", "Coffee", "Coffee", null,
                null, null, null, "CUP", BigDecimal.ONE, null, false, false, false, false, ProductMode.ITEM, "ACTIVE", null, null),
                List.of(new ItemPrice(8L, catalogId, 7L, "Regular", BigDecimal.TEN, true, null, null)),
                List.of(new ItemClassAssignment(11L, catalogId, 7L, 6L, 1, 2, 0, PricingMode.INCLUDED, null, null)));
    }

    private void expectStatus(int status, MockHttpServletRequestBuilder request) throws Exception {
        assertEquals(status, mvc.perform(request).andReturn().getResponse().getStatus());
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void categoryCrudAndOrderingUseTheResolvedCatalog(boolean group) throws Exception {
        long id = catalogId(group);
        String path = base(group) + "/categories";
        String body = "{\"code\":\"001\",\"name\":\"Food\",\"status\":\"ACTIVE\"}";
        when(categories.findAll(id)).thenReturn(List.of(category(id)));
        when(categories.findById(id, 7L)).thenReturn(category(id));
        when(categories.create(eq(id), any())).thenReturn(category(id));
        when(categories.update(eq(id), eq(7L), any())).thenReturn(category(id));
        when(categories.reorder(eq(id), any())).thenReturn(List.of(category(id)));

        expectStatus(200, get(path));
        var fetched = mvc.perform(get(path + "/7")).andReturn().getResponse();
        assertEquals(200, fetched.getStatus());
        assertTrue(fetched.getContentAsString().contains("\"catalogId\":" + id));
        var created = mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(body))
                .andReturn().getResponse();
        assertEquals(201, created.getStatus());
        assertEquals(path + "/7", created.getHeader("Location"));
        expectStatus(200, put(path + "/7").contentType(MediaType.APPLICATION_JSON).content(body));
        expectStatus(204, delete(path + "/7"));
        expectStatus(200, put(path + "/order").contentType(MediaType.APPLICATION_JSON)
                .content("{\"parentId\":null,\"orderedIds\":[7]}"));

        verify(categories).findAll(id);
        verify(categories).findById(id, 7L);
        verify(categories).create(eq(id), any());
        verify(categories).update(eq(id), eq(7L), any());
        verify(categories).delete(id, 7L);
        verify(categories).reorder(eq(id), any());
        verifyNoMoreInteractions(categories);
        verifyNoInteractions(items);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void assignmentsUseOwnerCatalogAndValidateNestedSelections(boolean group) throws Exception {
        long catalog = catalogId(group);
        String path = base(group) + "/items";
        String body = itemBody().replace("\"prices\"", """
                "productMode":"COMBO","classAssignments":[{"classId":6,"minSelection":1,
                "maxSelection":2,"displayOrder":0,"pricingMode":"INCLUDED"}],"prices"
                """);
        when(items.create(eq(catalog), any())).thenReturn(item(catalog));
        when(items.update(eq(catalog), eq(7L), any())).thenReturn(item(catalog));
        expectStatus(201, post(path).contentType(MediaType.APPLICATION_JSON).content(body));
        verify(items).create(eq(catalog), argThat(r -> r.productMode() == ProductMode.COMBO
                && r.classAssignments().getFirst().classId() == 6L));
        expectStatus(200, put(path + "/7").contentType(MediaType.APPLICATION_JSON).content(body));
        verify(items).update(eq(catalog), eq(7L), argThat(r -> r.classAssignments().getFirst().minSelection() == 1));
        expectStatus(400, put(path + "/7").contentType(MediaType.APPLICATION_JSON)
                .content(body.replace("\"maxSelection\":2", "\"maxSelection\":0")));
        expectStatus(400, post(path).contentType(MediaType.APPLICATION_JSON)
                .content(body.replace("INCLUDED", "ITEM_PRICE")));
        verifyNoMoreInteractions(items);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void itemCrudAndPricesUseTheResolvedCatalog(boolean group) throws Exception {
        long id = catalogId(group);
        String path = base(group) + "/items";
        when(items.findAll(id)).thenReturn(List.of(item(id)));
        when(items.findById(id, 7L)).thenReturn(item(id));
        when(items.create(eq(id), any())).thenReturn(item(id));
        when(items.update(eq(id), eq(7L), any())).thenReturn(item(id));

        expectStatus(200, get(path));
        var fetched = mvc.perform(get(path + "/7")).andReturn().getResponse();
        assertEquals(200, fetched.getStatus());
        assertTrue(fetched.getContentAsString().contains("\"catalogId\":" + id));
        assertTrue(fetched.getContentAsString().contains("\"prices\":[{\"id\":8,\"catalogId\":" + id));
        assertTrue(fetched.getContentAsString().contains("\"productMode\":\"ITEM\""));
        assertTrue(fetched.getContentAsString().contains("\"classAssignments\":[{"));
        assertTrue(fetched.getContentAsString().contains("\"required\":true"));
        var created = mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(itemBody()))
                .andReturn().getResponse();
        assertEquals(201, created.getStatus());
        assertEquals(path + "/7", created.getHeader("Location"));
        expectStatus(200, put(path + "/7").contentType(MediaType.APPLICATION_JSON).content(itemBody()));
        expectStatus(204, delete(path + "/7"));

        verify(items).findAll(id);
        verify(items).findById(id, 7L);
        verify(items).create(eq(id), any());
        verify(items).update(eq(id), eq(7L), any());
        verify(items).delete(id, 7L);
        verifyNoMoreInteractions(items);
        verifyNoInteractions(categories);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void resourcesOutsideTheSelectedCatalogReturnNotFound(boolean group) throws Exception {
        long id = catalogId(group);
        when(categories.findById(id, 99L)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        when(items.findById(id, 99L)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        expectStatus(404, get(base(group) + "/categories/99"));
        expectStatus(404, get(base(group) + "/items/99"));
        verify(categories).findById(id, 99L);
        verify(items).findById(id, 99L);
        verifyNoMoreInteractions(categories, items);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void missingOrInactiveOwnerPreventsBusinessServiceCalls(boolean group) throws Exception {
        if (group) when(catalogs.findForGroup(1L)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        else when(catalogs.findForCompany(1L)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        expectStatus(404, get(base(group) + "/categories"));
        expectStatus(404, get(base(group) + "/items"));
        expectStatus(404, delete(base(group) + "/categories/7"));
        expectStatus(404, delete(base(group) + "/items/7"));
        verifyNoInteractions(categories, items);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void invalidBodiesDoNotReachCatalogOrBusinessServices(boolean group) throws Exception {
        expectStatus(400, post(base(group) + "/categories").contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"001\",\"name\":\"\"}"));
        expectStatus(400, post(base(group) + "/items").contentType(MediaType.APPLICATION_JSON)
                .content(itemBody().replace("\"name\":\"Coffee\"", "\"name\":\"\"")));
        verifyNoInteractions(catalogs, categories, items);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void itemConflictsPreserveInlineValidationMessages(boolean group) throws Exception {
        for (RuntimeException error : new RuntimeException[]{new ItemCodeConflictException(),
                new ItemNameConflictException(), new ItemQuantityConflictException()}) {
            when(items.update(eq(catalogId(group)), eq(7L), any())).thenThrow(error);
            var response = mvc.perform(put(base(group) + "/items/7").contentType(MediaType.APPLICATION_JSON)
                    .content(itemBody())).andReturn().getResponse();
            assertEquals(409, response.getStatus());
            assertTrue(response.getContentAsString().contains("\"message\":\"" + error.getMessage() + "\""));
        }
    }
}
