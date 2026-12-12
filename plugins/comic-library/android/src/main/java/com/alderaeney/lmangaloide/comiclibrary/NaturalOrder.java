package com.alderaeney.lmangaloide.comiclibrary;

import java.text.Collator;

/**
 * Compares names the way people sort them: case-insensitively, and with runs of
 * digits compared as numbers, so "Vol 2" comes before "Vol 10".
 */
final class NaturalOrder {

    private static final Collator COLLATOR = Collator.getInstance();

    static {
        COLLATOR.setStrength(Collator.SECONDARY);
    }

    private NaturalOrder() {}

    static int compare(String a, String b) {
        int i = 0;
        int j = 0;
        while (i < a.length() && j < b.length()) {
            char ca = a.charAt(i);
            char cb = b.charAt(j);
            if (Character.isDigit(ca) && Character.isDigit(cb)) {
                int endA = digitsEnd(a, i);
                int endB = digitsEnd(b, j);
                int result = compareNumbers(a.substring(i, endA), b.substring(j, endB));
                if (result != 0) {
                    return result;
                }
                i = endA;
                j = endB;
            } else {
                int endA = textEnd(a, i);
                int endB = textEnd(b, j);
                int result = COLLATOR.compare(a.substring(i, endA), b.substring(j, endB));
                if (result != 0) {
                    return result;
                }
                i = endA;
                j = endB;
            }
        }
        return Integer.compare(a.length() - i, b.length() - j);
    }

    private static int digitsEnd(String s, int start) {
        int end = start;
        while (end < s.length() && Character.isDigit(s.charAt(end))) {
            end++;
        }
        return end;
    }

    private static int textEnd(String s, int start) {
        int end = start;
        while (end < s.length() && !Character.isDigit(s.charAt(end))) {
            end++;
        }
        return end;
    }

    /** Compares digit runs by value, without overflowing on long ones. */
    private static int compareNumbers(String a, String b) {
        String x = a.replaceFirst("^0+(?=.)", "");
        String y = b.replaceFirst("^0+(?=.)", "");
        if (x.length() != y.length()) {
            return Integer.compare(x.length(), y.length());
        }
        int result = x.compareTo(y);
        return result != 0 ? result : Integer.compare(a.length(), b.length());
    }
}
