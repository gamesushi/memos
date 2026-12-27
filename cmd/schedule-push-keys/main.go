// Command schedule-push-keys creates an environment file for one deployment.
package main

import (
	"fmt"
	"log"
	"os"
	"strings"

	webpush "github.com/SherClockHolmes/webpush-go"
)

func main() {
	if len(os.Args) != 3 || strings.ContainsAny(os.Args[1], "\r\n \t") || !strings.HasPrefix(os.Args[1], "https://") && !strings.Contains(os.Args[1], "@") {
		log.Fatal("usage: schedule-push-keys CONTACT_EMAIL_OR_HTTPS_URL OUTPUT_FILE")
	}
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		log.Fatal("could not generate VAPID keys")
	}
	f, err := os.OpenFile(os.Args[2], os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		log.Fatal(err)
	}
	_, err = fmt.Fprintf(f, "MEMOS_PUSH_CONTACT=%s\nMEMOS_PUSH_PUBLIC_KEY=%s\nMEMOS_PUSH_PRIVATE_KEY=%s\n", strings.TrimPrefix(os.Args[1], "mailto:"), public, private)
	if closeErr := f.Close(); err != nil || closeErr != nil {
		log.Fatal("could not write the complete environment file")
	}
}
