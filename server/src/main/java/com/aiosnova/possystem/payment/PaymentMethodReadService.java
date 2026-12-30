package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.payment.PaymentModels.PaymentMethod;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Profile("database")
@Service
@Transactional(readOnly = true)
public class PaymentMethodReadService {
    private final PosCatalogService catalogs;
    private final PaymentMethodService methods;

    public PaymentMethodReadService(PosCatalogService catalogs, PaymentMethodService methods) {
        this.catalogs = catalogs;
        this.methods = methods;
    }

    public List<PaymentMethod> listForCompany(Long companyId, boolean activeOnly) {
        return methods.list(catalogs.findForCompany(companyId).id(), activeOnly);
    }

    public List<PaymentMethod> listForGroup(Long groupId, boolean activeOnly) {
        return methods.list(catalogs.findForGroup(groupId).id(), activeOnly);
    }
}
