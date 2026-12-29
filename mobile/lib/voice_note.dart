/// A note box with a mic button: speak and the words are typed in (phone's speech recognition).
library;

import 'app_icons.dart';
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
      padding: const EdgeInsets.fromLTRB(12, 10, 14, 10),
      child: Row(
        children: [
          Tooltip(
            message: _listening ? 'Stop' : 'Speak a note',
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: _toggle,
              child: CircleAvatar(
                radius: 20,
                backgroundColor: _listening ? AppColors.danger : AppColors.primarySoft,
                child: Icon(_listening ? AppIcons.square : AppIcons.mic,
                    size: 21, color: _listening ? Colors.white : AppColors.primary),
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: TextField(
              controller: widget.controller,
              minLines: 1,
              maxLines: 5,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(
                hintText: _listening ? 'Listening…' : widget.hint,
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                contentPadding: const EdgeInsets.symmetric(vertical: 8),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
