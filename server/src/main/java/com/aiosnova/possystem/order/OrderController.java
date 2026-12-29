package com.aiosnova.possystem.order;

import com.aiosnova.possystem.catalog.PosCatalogService;
import static com.aiosnova.possystem.order.OrderModels.*;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("database")
@RequestMapping("/api/{ownerType:companies|groups}/{ownerId}/orders")
public class OrderController {
    private final PosCatalogService catalogs;
    private final OrderService orders;
    public OrderController(PosCatalogService catalogs, OrderService orders) { this.catalogs = catalogs; this.orders = orders; }
    private Long catalog(String ownerType, Long ownerId) {
        return ("companies".equals(ownerType) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId)).id();
    }
    @GetMapping
    public ResponseEntity<List<Order>> list(@PathVariable String ownerType, @PathVariable Long ownerId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.list(catalog(ownerType, ownerId)));
    }
    // Keep reserved paths such as /live available to their own handler mappings.
    @GetMapping("/{id:[0-9a-fA-F-]{36}}")
    public ResponseEntity<Order> find(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable UUID id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.find(catalog(ownerType, ownerId), id.toString()));
    }
    @GetMapping("/history")
    public ResponseEntity<List<Order>> history(@PathVariable String ownerType, @PathVariable Long ownerId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.history(catalog(ownerType, ownerId)));
    }
    @GetMapping("/void-reasons")
    public ResponseEntity<List<String>> voidReasons(@PathVariable String ownerType, @PathVariable Long ownerId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.voidReasons(catalog(ownerType, ownerId)));
    }
    public record ReasonRequest(@jakarta.validation.constraints.NotBlank @jakarta.validation.constraints.Size(max=500) String reason) {}
    public record ReasonResponse(String reason) {}
    @PostMapping("/void-reasons")
    public ResponseEntity<ReasonResponse> addVoidReason(@PathVariable String ownerType, @PathVariable Long ownerId, @Valid @RequestBody ReasonRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new ReasonResponse(orders.addVoidReason(catalog(ownerType, ownerId), request.reason())));
    }
    @PostMapping
    public ResponseEntity<Order> create(@PathVariable String ownerType, @PathVariable Long ownerId, @Valid @RequestBody CreateRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.create(catalog(ownerType, ownerId), request));
    }
    @PostMapping("/transfer")
    public ResponseEntity<List<Order>> transfer(@PathVariable String ownerType, @PathVariable Long ownerId, @Valid @RequestBody TransferRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.transfer(catalog(ownerType, ownerId), request));
    }
    @PostMapping("/units/{id}/void")
    public ResponseEntity<List<Order>> voidUnit(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable UUID id, @Valid @RequestBody VoidRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.voidUnit(catalog(ownerType, ownerId), id.toString(), request));
    }
    @PostMapping("/units/{id}/edit")
    public ResponseEntity<List<Order>> editUnit(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable UUID id, @Valid @RequestBody EditUnitRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.editUnit(catalog(ownerType, ownerId), id.toString(), request));
    }
    @PostMapping("/{id}/void")
    public ResponseEntity<List<Order>> voidOrder(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable UUID id, @Valid @RequestBody VoidOrderRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(orders.voidOrder(catalog(ownerType, ownerId), id.toString(), request));
    }
}
