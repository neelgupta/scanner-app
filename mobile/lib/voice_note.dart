/// A note box with a mic button: speak and the words are typed in (phone's speech recognition).
library;

import 'package:material_ui/material_ui.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import 'theme.dart';
import 'ui.dart';

class VoiceNoteField extends StatefulWidget {
  const VoiceNoteField({super.key, required this.controller, this.hint = 'What did you talk about?'});
  final TextEditingController controller;
  final String hint;

  @override
  State<VoiceNoteField> createState() => _VoiceNoteFieldState();
}

class _VoiceNoteFieldState extends State<VoiceNoteField> {
  static final _speech = SpeechToText();
  bool _listening = false;
  String _before = '';

  @override
  void dispose() {
    if (_listening) _speech.stop();
    super.dispose();
  }

  Future<void> _toggle() async {
    if (_listening) {
      await _speech.stop();
      if (mounted) setState(() => _listening = false);
      return;
    }
    final ok = await _speech.initialize(
      onStatus: (s) {
        if ((s == 'done' || s == 'notListening') && mounted) setState(() => _listening = false);
      },
      onError: (e) {
        if (mounted) setState(() => _listening = false);
      },
    );
    if (!mounted) return;
    if (!ok) {
      snack(context, 'Voice notes need microphone permission and speech recognition on this phone.');
      return;
    }
    final text = widget.controller.text.trim();
    _before = text.isEmpty ? '' : '$text ';
    setState(() => _listening = true);
    await _speech.listen(
      onResult: (SpeechRecognitionResult r) {
        widget.controller.text = '$_before${r.recognizedWords}';
        widget.controller.selection = TextSelection.collapsed(offset: widget.controller.text.length);
      },
      listenOptions: SpeechListenOptions(listenMode: ListenMode.dictation, partialResults: true, cancelOnError: true),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Panel(
      padding: const EdgeInsets.fromLTRB(12, 12, 14, 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Tooltip(
            message: _listening ? 'Stop' : 'Speak a note',
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: _toggle,
              child: Container(
                width: 52,
                height: 52,
                decoration: BoxDecoration(
                  color: _listening ? const Color(0xFFDC2626) : AppColors.navy,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(_listening ? Icons.stop_rounded : Icons.mic_none_rounded, color: Colors.white),
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: TextField(
              controller: widget.controller,
              minLines: 2,
              maxLines: 5,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(
                hintText: _listening ? 'Listening…' : widget.hint,
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                contentPadding: const EdgeInsets.only(top: 4),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
