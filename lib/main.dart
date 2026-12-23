import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'api.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  prefs = await SharedPreferences.getInstance();
  runApp(const App());
}

class App extends StatelessWidget {
  const App({super.key});
  ThemeData theme(Brightness b) => ThemeData(colorSchemeSeed: const Color(0xff19c39a), brightness: b);
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'BY HIM',
        debugShowCheckedModeBanner: false,
        theme: theme(Brightness.light),
        darkTheme: theme(Brightness.dark),
        locale: const Locale('ar'),
        supportedLocales: const [Locale('ar')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: prefs.getString('token') == null ? const Login() : const Shell(),
      );
}

void goTo(BuildContext c, Widget w) =>
    Navigator.of(c).pushReplacement(MaterialPageRoute(builder: (_) => w));

class Login extends StatefulWidget {
  const Login({super.key});
  @override
  State<Login> createState() => _Login();
}

class _Login extends State<Login> {
  final phone = TextEditingController(), code = TextEditingController();
  bool busy = false;
  String? error;
  Future<void> submit() async {
    setState(() { busy = true; error = null; });
    try {
      await login(phone.text, code.text);
      if (mounted) goTo(context, const Shell());
    } catch (e) {
      if (mounted) setState(() { busy = false; error = e is String ? e : 'اتأكد من النت وجرّب تاني'; });
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Center(
          child: ListView(shrinkWrap: true, padding: const EdgeInsets.all(24), children: [
            const Text('BY HIM', textAlign: TextAlign.center, style: TextStyle(fontSize: 36, fontWeight: FontWeight.w900)),
            const SizedBox(height: 32),
            TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'رقم الموبايل', border: OutlineInputBorder())),
            const SizedBox(height: 12),
            TextField(controller: code, decoration: InputDecoration(labelText: 'الكود', errorText: error, border: const OutlineInputBorder())),
            const SizedBox(height: 16),
            FilledButton(onPressed: busy ? null : submit, child: Text(busy ? 'جاري التحقق...' : 'دخول')),
          ]),
        ),
      );
}

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _Shell();
}

class _Shell extends State<Shell> {
  int tab = 0;
  List exams = cachedExams();
  String? note;

  @override
  void initState() {
    super.initState();
    refresh();
  }

  Future<void> logout() async {
    await prefs.clear();
    if (mounted) goTo(context, const Login());
  }

  Future<void> refresh() async {
    try {
      final list = await fetchExams();
      if (mounted) setState(() { exams = list; note = null; });
    } catch (e) {
      if (e == 'auth') return logout();
      if (mounted) setState(() => note = 'مفيش اتصال، دي آخر بيانات محفوظة');
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tab == 0 ? 'الامتحانات' : 'حسابي')),
        // IndexedStack keeps both tabs alive, so switching never reloads
        body: IndexedStack(index: tab, children: [
          RefreshIndicator(
            onRefresh: refresh,
            child: ListView(padding: const EdgeInsets.all(12), children: [
              if (note != null) Text(note!, textAlign: TextAlign.center),
              if (exams.isEmpty) const Padding(padding: EdgeInsets.all(32), child: Text('مفيش امتحانات ظاهرة', textAlign: TextAlign.center)),
              for (final e in exams)
                Card(child: ListTile(
                  title: Text('${e['title'] ?? 'امتحان'}'),
                  subtitle: Text('${e['desc'] ?? ''}'),
                  trailing: Text('${e['n'] ?? ''} سؤال'),
                )),
            ]),
          ),
          Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(prefs.getString('name') ?? '', style: const TextStyle(fontSize: 22)),
            TextButton(onPressed: logout, child: const Text('تسجيل خروج')),
          ])),
        ]),
        bottomNavigationBar: NavigationBar(
          selectedIndex: tab,
          onDestinationSelected: (i) => setState(() => tab = i),
          destinations: const [
            NavigationDestination(icon: Icon(Icons.assignment_outlined), label: 'الامتحانات'),
            NavigationDestination(icon: Icon(Icons.person_outline), label: 'حسابي'),
          ],
        ),
      );
}
