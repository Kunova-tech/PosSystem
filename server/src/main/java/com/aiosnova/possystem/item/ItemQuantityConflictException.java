package com.aiosnova.possystem.item;

public class ItemQuantityConflictException extends RuntimeException {
    public ItemQuantityConflictException() {
        super("Item quantity changed. Reopen the item before saving.");
    }
}
