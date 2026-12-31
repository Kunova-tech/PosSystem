package com.aiosnova.possystem.item;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@RestController
@RequestMapping("/api/item-library/1/menu-books")
public class MenuBookController {
    private final JdbcTemplate db;
    private final ItemService items;
    private final ItemRepository repository;

    public MenuBookController(JdbcTemplate db, ItemService items, ItemRepository repository) {
        this.db = db;
        this.items = items;
        this.repository = repository;
    }

    public record Book(UUID id, @NotBlank @Size(max = 100) String name, @PositiveOrZero long revision,
                       @NotNull Set<@NotNull @Positive Long> itemIds,
                       @NotNull Set<@NotNull @Positive Long> catalogIds) {}

    @GetMapping
    @Transactional(readOnly = true)
    public List<Book> list() {
        var books = db.query("SELECT * FROM menu_books ORDER BY name", (rs, index) ->
                new Book(UUID.fromString(rs.getString("id")), rs.getString("name"), rs.getLong("revision"),
                        new TreeSet<>(), new TreeSet<>()));
        Map<String, Book> byId = new HashMap<>();
        books.forEach(book -> byId.put(book.id().toString(), book));
        db.query("""
                SELECT book_id, item_id FROM menu_book_items JOIN items ON items.id = item_id
                WHERE items.deleted_at IS NULL
                """, rs -> { byId.get(rs.getString(1)).itemIds().add(rs.getLong(2)); });
        db.query("SELECT book_id, catalog_id FROM menu_book_outlets",
                rs -> { byId.get(rs.getString(1)).catalogIds().add(rs.getLong(2)); });
        return books;
    }

    @PutMapping
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public UUID save(@Valid @RequestBody Book book) {
        UUID key = book.id() == null ? UUID.randomUUID() : book.id();
        String id = key.toString();
        Long central = items.centralCatalogId();
        var targets = new TreeSet<>(book.catalogIds());
        targets.addAll(db.queryForList("SELECT catalog_id FROM menu_book_outlets WHERE book_id=?", Long.class, id));
        var locks = new TreeSet<>(targets);
        locks.add(central);
        for (Long catalog : locks) {
            if (!repository.lockActiveCatalog(catalog) || (targets.contains(catalog) && !repository.isCompanyCatalog(catalog))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Please select active outlets.");
            }
        }
        if (book.id() == null) {
            db.update("INSERT INTO menu_books(id,name) VALUES (?,?)", id, book.name().strip());
        } else if (db.update("UPDATE menu_books SET name=?, revision=revision+1 WHERE id=? AND revision=?",
                book.name().strip(), id, book.revision()) != 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Menu changed. Refresh and retry.");
        }
        var previous = new HashSet<>(db.queryForList("""
                SELECT item_id FROM menu_book_items JOIN items ON items.id=item_id
                WHERE book_id=? AND deleted_at IS NULL
                """, Long.class, id));
        db.update("DELETE FROM menu_book_items WHERE book_id=?", id);
        db.update("DELETE FROM menu_book_outlets WHERE book_id=?", id);
        for (Long item : book.itemIds()) {
            if (db.update("""
                    INSERT INTO menu_book_items SELECT ?, id FROM items WHERE id=? AND deleted_at IS NULL
                    """, id, item) != 1) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Item unavailable. Refresh and retry.");
            }
        }
        for (Long target : book.catalogIds()) {
            db.update("INSERT INTO menu_book_outlets VALUES (?,?)", id, target);
        }
        for (Long target : targets) {
            var removed = new TreeSet<>(previous);
            removed.removeAll(db.queryForList("""
                    SELECT item_id FROM menu_book_items JOIN menu_book_outlets USING(book_id) WHERE catalog_id=?
                    """, Long.class, target));
            removed.removeIf(item -> !repository.menuManaged(target, item));
            var added = new TreeSet<Long>();
            if (book.catalogIds().contains(target)) {
                added.addAll(book.itemIds());
                added.removeAll(db.queryForList("SELECT item_id FROM item_catalogs WHERE catalog_id=? AND enabled",
                        Long.class, target));
            }
            sync(central, target, added, true);
            sync(central, target, removed, false);
        }
        return key;
    }

    // Add options before their parent products. Remove parents first.
    private void sync(Long central, Long target, Set<Long> pending, boolean enable) {
        while (!pending.isEmpty()) {
            int count = pending.size();
            for (var iterator = pending.iterator(); iterator.hasNext();) {
                Long item = iterator.next();
                if (enable ? repository.hasMissingSharedOptions(item, target)
                           : repository.isNeededByListedItem(item, target, false)) continue;
                if (!enable) markManaged(target, item, false);
                Long revision = repository.findListings(item).stream().filter(row -> target.equals(row.catalogId()))
                        .map(ItemRepository.Listing::revision).findFirst().orElse(null);
                items.updateCompanyListings(central, item,
                        List.of(new ItemService.ListingChange(target, enable, revision, null)));
                if (enable) markManaged(target, item, true);
                iterator.remove();
            }
            if (count == pending.size()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Check option availability and dependencies for item IDs " + pending + " in catalog " + target);
            }
        }
    }

    private void markManaged(Long target, Long item, boolean managed) {
        db.update("UPDATE item_catalogs SET menu_managed=? WHERE catalog_id=? AND item_id=?", managed, target, item);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<?> failure(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("message", error.getReason()));
    }

    @ExceptionHandler(DuplicateKeyException.class)
    public ResponseEntity<?> duplicate() {
        return ResponseEntity.status(409).body(Map.of("message", "Menu name already exists."));
    }
}
