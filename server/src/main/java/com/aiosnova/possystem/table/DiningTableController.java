package com.aiosnova.possystem.table;

import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.table.DiningTableService.Position;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.ResponseEntity;

@RestController
@Profile("database")
@RequestMapping("/api/{ownerType:companies|groups}/{ownerId}/tables")
public class DiningTableController {
    public record TableRequest(@NotBlank @Size(max=80) String name, @Min(1) @Max(100) int seats,
                               @NotNull @Pattern(regexp="ACTIVE|INACTIVE") String status, TableShape shape) {
        public TableRequest {
            if (shape == null) shape = TableShape.SQUARE;
        }
    }
    private final DiningTableService service;
    private final PosCatalogService catalogs;
    public DiningTableController(DiningTableService service, PosCatalogService catalogs) {
        this.service = service;
        this.catalogs = catalogs;
    }
    private Long catalogId(String type, Long ownerId) {
        return ("companies".equals(type) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId)).id();
    }
    @ExceptionHandler(DiningTableService.TableConflict.class)
    public ResponseEntity<Map<String, String>> tableConflict(DiningTableService.TableConflict failure) {
        return ResponseEntity.status(failure.getStatusCode()).body(Map.of("message", failure.getReason()));
    }
    @GetMapping
    public List<DiningTableService.DiningTable> list(@PathVariable String ownerType, @PathVariable Long ownerId) {
        return service.list(catalogId(ownerType, ownerId));
    }
    @GetMapping("/{id}")
    public DiningTableService.DiningTable find(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id) {
        return service.find(catalogId(ownerType, ownerId), id);
    }
    @GetMapping("/layout")
    public List<DiningTableService.Position> positions(@PathVariable String ownerType, @PathVariable Long ownerId) {
        return service.positions(catalogId(ownerType, ownerId));
    }
    public record LayoutRequest(@NotNull @Size(max=1000) List<@NotNull @Valid Position> positions) {}
    @PutMapping("/layout")
    public List<DiningTableService.Position> savePositions(@PathVariable String ownerType, @PathVariable Long ownerId, @Valid @RequestBody LayoutRequest body) {
        return service.savePositions(catalogId(ownerType, ownerId), body.positions());
    }
    @PostMapping
    public ResponseEntity<DiningTableService.DiningTable> create(@PathVariable String ownerType, @PathVariable Long ownerId, @Valid @RequestBody TableRequest body) {
        return ResponseEntity.status(201).body(service.save(catalogId(ownerType, ownerId), null, body));
    }
    @PutMapping("/{id}")
    public DiningTableService.DiningTable update(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id, @Valid @RequestBody TableRequest body) {
        return service.save(catalogId(ownerType, ownerId), id, body);
    }
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id) {
        service.delete(catalogId(ownerType, ownerId), id);
        return ResponseEntity.noContent().build();
    }
}
