package com.aiosnova.possystem.payment;

import static com.aiosnova.possystem.payment.PaymentModels.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogService;
import java.sql.SQLException;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class PaymentMethodControllerTest {
    private static final String COMPANY = "/api/companies/1/payment-methods";
    private static final String GROUP = "/api/groups/1/payment-methods";
    private final PaymentMethodService methods = mock(PaymentMethodService.class);
    private MockMvc mvc;

    @BeforeEach void setup() {
        var catalogs = mock(PosCatalogService.class);
        when(catalogs.findForCompany(1L)).thenReturn(new PosCatalog(101L, 1L, null));
        when(catalogs.findForGroup(1L)).thenReturn(new PosCatalog(202L, null, 1L));
        var reads = new PaymentMethodReadService(catalogs, methods);
        mvc = MockMvcBuilders.standaloneSetup(new PaymentMethodController(catalogs, methods, reads)).build();
    }

    @Test void routesUseTheResolvedCatalog() throws Exception {
        var card = new PaymentMethod(7L, 101L, "Card", MethodType.CARD, 1, true, null, null);
        var request = new PaymentMethodRequest("Card", MethodType.CARD);
        when(methods.create(101L, request)).thenReturn(card);
        var body = "{\"name\":\"Card\",\"methodType\":\"CARD\"}";
        mvc.perform(post(COMPANY).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andExpect(header().string("Location", COMPANY + "/7"));
        mvc.perform(get(GROUP).param("activeOnly", "true")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(get(COMPANY + "/7")).andExpect(status().isOk());
        mvc.perform(put(COMPANY + "/7").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk());
        mvc.perform(put(GROUP + "/7/active").contentType(MediaType.APPLICATION_JSON).content("{\"active\":false}"))
                .andExpect(status().isOk());
        mvc.perform(put(GROUP + "/order").contentType(MediaType.APPLICATION_JSON).content("{\"orderedIds\":[7,2]}"))
                .andExpect(status().isOk());
        mvc.perform(delete(COMPANY + "/7")).andExpect(status().isNoContent());
        verify(methods).list(202L, true);
        verify(methods).find(101L, 7L);
        verify(methods).update(101L, 7L, request);
        verify(methods).setActive(202L, 7L, false);
        verify(methods).reorder(202L, List.of(7L, 2L));
        verify(methods).delete(101L, 7L);
    }

    @Test void malformedRequestsNeverReachTheService() throws Exception {
        for (var body : List.of("{}", "{\"name\":\"  \",\"methodType\":\"CASH\"}",
                "{\"name\":\"Cash\",\"methodType\":0}",
                "{\"name\":\"X\",\"methodType\":\"INVALID\"}", "{\"name\":\"" + "a".repeat(101) + "\",\"methodType\":\"QR\"}")) {
            mvc.perform(post(COMPANY).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isBadRequest());
        }
        mvc.perform(put(COMPANY + "/7/active").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put(COMPANY + "/order").contentType(MediaType.APPLICATION_JSON).content("{\"orderedIds\":[0]}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(methods);
    }

    @Test void missingPaymentTableReportsUnavailable() throws Exception {
        when(methods.list(101L, false)).thenThrow(new BadSqlGrammarException("list", "SELECT",
                new SQLException("Table unavailable", "42S02")));
        mvc.perform(get(COMPANY)).andExpect(status().isServiceUnavailable());
    }
}
