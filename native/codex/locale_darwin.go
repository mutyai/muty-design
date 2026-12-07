//go:build desktop && darwin

package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Foundation
#import <Foundation/Foundation.h>
#include <stdlib.h>
#include <string.h>
static char *mutySystemLocale(void) {
 @autoreleasepool {
  NSString *language = [[NSLocale preferredLanguages] firstObject];
  return language ? strdup(language.UTF8String) : NULL;
 }
}
*/
import "C"

import "unsafe"

func systemLocale() string {
	locale := C.mutySystemLocale()
	defer C.free(unsafe.Pointer(locale))
	return C.GoString(locale)
}
