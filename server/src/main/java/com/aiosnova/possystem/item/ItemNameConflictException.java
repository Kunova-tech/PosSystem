package com.aiosnova.possystem.item;

public class ItemNameConflictException extends RuntimeException {
    public ItemNameConflictException() {
        super("Item name is already in use.");
    }
}
