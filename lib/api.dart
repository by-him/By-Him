import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

const _db = 'https://omqr-8a2ba-default-rtdb.firebaseio.com/omar_data';
const _ans = 'https://by-him-ans.omarkakrotot.workers.dev';
late SharedPreferences prefs;

String norm(Object? v) => '${v ?? ''}'
    .replaceAllMapped(RegExp('[٠-٩]'), (m) => '${m[0]!.codeUnitAt(0) - 0x660}')
    .toUpperCase()
    .replaceAll(RegExp('[^A-Z0-9]'), '');

Future<dynamic> _get(String path) async {
  final r = await http.get(Uri.parse('$_db/$path.json')).timeout(const Duration(seconds: 15));
  if (r.statusCode != 200) throw 'مش قادر أوصل للبيانات';
  return jsonDecode(utf8.decode(r.bodyBytes));
}

Future<void> login(String phone, String code) async {
  final students = (await _get('students') as Map?) ?? {};
  final found = students.entries.where((e) => norm(e.value?['code']) == norm(code));
  if (found.isEmpty) throw 'هذا الكود غير موجود، راجع الأستاذ';
  final uid = found.first.key, s = found.first.value;
  if (s['kicked'] != null) throw 'حسابك موقوف، راجع الأستاذ';
  final saved = await _get('users/$uid/profile/phone');
  if (saved != null && norm(saved) != norm(phone)) throw 'رقم الموبايل غير مطابق لهذا الكود';
  final r = await http.post(Uri.parse('$_ans/login'),
      headers: {'content-type': 'application/json'},
      body: jsonEncode({'uid': uid, 'code': norm(code), 'phone': norm(phone), 'name3': s['name']}))
      .timeout(const Duration(seconds: 15));
  final j = jsonDecode(utf8.decode(r.bodyBytes));
  if (j['ok'] != true) throw 'الدخول فشل، جرّب تاني';
  await prefs.setString('token', j['token']);
  await prefs.setString('name', '${s['name'] ?? ''}');
}

List cachedExams() => jsonDecode(prefs.getString('exams') ?? '[]');

Future<List> fetchExams() async {
  final r = await http.get(Uri.parse('$_ans/papers'),
      headers: {'authorization': 'Bearer ${prefs.getString('token')}'})
      .timeout(const Duration(seconds: 15));
  if (r.statusCode == 401) throw 'auth';
  final j = jsonDecode(utf8.decode(r.bodyBytes));
  if (j['ok'] != true) throw 'net';
  await prefs.setString('exams', jsonEncode(j['exams'] ?? []));
  return cachedExams();
}
