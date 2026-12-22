package com.aiosnova.possystem.itemclass;

import com.fasterxml.jackson.annotation.JsonUnwrapped;

public record ItemClassSummary(@JsonUnwrapped ItemClass itemClass, long optionCount) {
}
