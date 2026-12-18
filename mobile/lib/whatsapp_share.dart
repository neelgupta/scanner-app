/// Sending a note and files to one person on WhatsApp (My network).
/// Android: MainActivity opens that person's chat with the files attached and the note as the caption.
/// Elsewhere, or with no files: wa.me opens the chat with the note typed in. Either way the user taps Send.
library;

import 'dart:io';

import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import 'ui.dart';
import 'activity.dart';

const _channel = MethodChannel('nokard/whatsapp');

/// Whether files can be attached on this phone.
bool get canAttachToWhatsApp => Platform.isAndroid;

/// Opens WhatsApp. Returns false when it isn't installed (with files) or couldn't be opened.
Future<bool> sendOnWhatsApp({required String phone, String? note, List<String> files = const []}) async {
  Activity.action('whatsapp_opened');
  final text = (note?.trim().isEmpty ?? true) ? null : note!.trim();
  if (files.isNotEmpty && canAttachToWhatsApp) {
    return await _channel.invokeMethod<bool>('send', {'phone': whatsappNumber(phone), 'text': text, 'files': files}) ??
        false;
  }
  return launchUrl(whatsappUri(phone, text), mode: LaunchMode.externalApplication);
}
